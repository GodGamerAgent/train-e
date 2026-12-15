"use server";

import { revalidatePath } from "next/cache";
import { adminAuthClient } from "@/lib/auth/client";
import { emailError, formValue } from "@/lib/auth/forms";
import { isLevelId } from "@/lib/courses/outline";
import { currentPrincipal } from "./server";

type Result = { message: string; rows?: { email: string; status: string }[] };

function collegeAddress(email: string) {
  const domain = process.env.TRAIN_E_COLLEGE_EMAIL_DOMAIN?.trim().toLowerCase();
  return Boolean(domain && email.split("@")[1] === domain && !emailError(email));
}

export async function importRoster(_previous: Result, form: FormData): Promise<Result> {
  const principal = await currentPrincipal(true);
  const admin = adminAuthClient();
  if (!principal?.roles.includes("admin") || !admin)
    return { message: "Administrator access required." };
  const course = formValue(form, "course");
  if (!isLevelId(course)) return { message: "Choose a course." };
  const authorized = await principal.client
    .from("courses")
    .select("id")
    .eq("id", course)
    .maybeSingle();
  if (!authorized.data) return { message: "Course unavailable." };
  const upload = form.get("rosterFile");
  if (upload instanceof File && upload.size > 16000)
    return { message: "Choose a CSV file under 16 KB." };
  const source =
    upload instanceof File && upload.size ? await upload.text() : formValue(form, "roster");
  if (source.length > 16000) return { message: "The roster exceeds 16 KB." };
  const emails = [
    ...new Set(
      source
        .replace(/^\uFEFF/, "")
        .split(/[\r\n]+/)
        .map((line) => (line.trim().match(/^"([^"]+)"$/)?.[1] ?? line.trim()).toLowerCase())
        .filter((email) => email && email !== "email"),
    ),
  ];
  if (emails.length === 0 || emails.length > 50 || emails.some((email) => !collegeAddress(email))) {
    return { message: "Enter 1–50 college email addresses in a single email column." };
  }
  const rows: NonNullable<Result["rows"]> = [];
  let succeeded = 0;
  for (const email of emails) {
    const member = await principal.client
      .from("members")
      .select("id")
      .eq("email", email)
      .maybeSingle();
    if (member.error) {
      rows.push({ email, status: "Could not check the account." });
      continue;
    }
    if (!member.data) {
      const invite = await admin.inviteUserByEmail(email);
      if (
        invite.error &&
        !["email_exists", "user_already_exists"].includes(invite.error.code ?? "")
      ) {
        rows.push({ email, status: "Invitation failed. Retry this address." });
        continue;
      }
    }
    const enrollment = await principal.client.rpc("enroll_roster_member", {
      p_course: course,
      p_email: email,
    });
    if (enrollment.error) {
      rows.push({ email, status: "Could not enroll. Retry this address." });
      continue;
    }
    succeeded++;
    rows.push({
      email,
      status: member.data ? "Enrolled existing account." : "Invited and enrolled.",
    });
  }
  await principal.client.rpc("record_roster_operation", {
    p_operation: "roster_import",
    p_course: course,
    p_success: succeeded,
    p_failed: rows.length - succeeded,
  });
  revalidatePath("/admin/users");
  revalidatePath("/admin/access");
  revalidatePath("/admin/operations");
  return { message: `Enrolled ${succeeded} of ${rows.length} students.`, rows };
}

export async function resendInvitation(_previous: Result, form: FormData): Promise<Result> {
  const principal = await currentPrincipal(true);
  const admin = adminAuthClient();
  const email = formValue(form, "email").trim().toLowerCase();
  if (!principal?.roles.includes("admin") || !admin)
    return { message: "Administrator access required." };
  if (!collegeAddress(email)) return { message: "Enter a college email address." };
  const member = await principal.client
    .from("members")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (!member.data) return { message: "Invite this address first." };
  const existing = await admin.getUserById(member.data.id);
  if (!existing.data.user) return { message: "Could not check invitation status." };
  if (existing.data.user.email_confirmed_at || existing.data.user.last_sign_in_at)
    return { message: "This account already accepted its invitation." };
  const { error } = await admin.inviteUserByEmail(email);
  await principal.client.rpc("record_roster_operation", {
    p_operation: "invitation_resend",
    p_course: null,
    p_success: error ? 0 : 1,
    p_failed: error ? 1 : 0,
  });
  revalidatePath("/admin/operations");
  return {
    message: error
      ? "Could not resend. Wait for the mail cooldown, then try again."
      : `Invitation resent to ${email}.`,
  };
}
