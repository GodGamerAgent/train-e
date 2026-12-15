"use server";

import { revalidatePath } from "next/cache";
import { adminAuthClient } from "../auth/client";
import { emailError, type FormResult, formValue } from "../auth/forms";
import { isCourseSlug, isRole, roles } from "./forms";
import { currentPrincipal } from "./server";

const denied: FormResult = {
  kind: "error",
  message: "You don’t have permission to make this change.",
};
const unavailable: FormResult = {
  kind: "error",
  message: "Train-e could not save the change. Try again.",
};

async function administrator() {
  const principal = await currentPrincipal(true);
  return principal?.roles.includes("admin") ? principal : null;
}

export async function inviteMember(_previous: FormResult, form: FormData): Promise<FormResult> {
  try {
    if (!(await administrator())) return denied;
    const email = formValue(form, "email").trim().toLowerCase();
    const issue = emailError(email);
    if (issue) return { kind: "error", fields: { email: issue } };
    const domain = process.env.TRAIN_E_COLLEGE_EMAIL_DOMAIN?.trim().toLowerCase();
    const admin = adminAuthClient();
    if (!admin || !domain) return unavailable;
    if (email.split("@")[1] !== domain) {
      return { kind: "error", fields: { email: `Use an email address at ${domain}.` } };
    }
    const { error } = await admin.inviteUserByEmail(email);
    if (error) {
      if (error.code === "email_exists" || error.code === "user_already_exists") {
        return {
          kind: "error",
          message: "This email already has an account. You can manage its roles below.",
        };
      }
      return unavailable;
    }
    revalidatePath("/admin/users");
    return { kind: "success", message: `Invitation sent to ${email}.` };
  } catch {
    return unavailable;
  }
}

export async function changeRole(_previous: FormResult, form: FormData): Promise<FormResult> {
  try {
    const principal = await administrator();
    if (!principal) return denied;
    const email = formValue(form, "email").trim().toLowerCase();
    const issue = emailError(email);
    const role = formValue(form, "role");
    const operation = formValue(form, "operation");
    if (issue || !isRole(role) || (operation !== "grant" && operation !== "remove")) {
      return {
        kind: "error",
        fields: {
          email: issue,
          role: isRole(role) ? undefined : "Choose the role to change.",
          operation:
            operation === "grant" || operation === "remove"
              ? undefined
              : "Choose whether to grant or remove the role.",
        },
      };
    }

    const { data: member, error } = await principal.client
      .from("members")
      .select("id")
      .eq("email", email)
      .maybeSingle();
    if (error) return unavailable;
    if (!member)
      return { kind: "error", fields: { email: "Invite this person before assigning a role." } };
    if (operation === "remove" && role === "admin" && member.id === principal.id) {
      return { kind: "error", message: "Ask another administrator to remove your Admin role." };
    }

    const change =
      operation === "grant"
        ? await principal.client.from("member_roles").insert({ member_id: member.id, role })
        : await principal.client
            .from("member_roles")
            .delete()
            .eq("member_id", member.id)
            .eq("role", role);
    if (change.error && change.error.code !== "23505") return unavailable;
    revalidatePath("/admin/users");
    revalidatePath("/admin/access");
    return {
      kind: "success",
      message: `${roles[role]} role ${operation === "grant" ? "granted to" : "removed from"} ${email}.`,
    };
  } catch {
    return unavailable;
  }
}

export async function changeCourseAccess(
  _previous: FormResult,
  form: FormData,
): Promise<FormResult> {
  try {
    const principal = await administrator();
    if (!principal) return denied;
    const email = formValue(form, "email").trim().toLowerCase();
    const issue = emailError(email);
    const slug = formValue(form, "course");
    const scope = formValue(form, "scope");
    const operation = formValue(form, "operation");
    if (
      issue ||
      !isCourseSlug(slug) ||
      (scope !== "student" && scope !== "instructor") ||
      (operation !== "grant" && operation !== "remove")
    ) {
      return {
        kind: "error",
        fields: {
          email: issue,
          course: isCourseSlug(slug) ? undefined : "Choose a course.",
          scope:
            scope === "student" || scope === "instructor"
              ? undefined
              : "Choose an enrollment or instructor assignment.",
          operation:
            operation === "grant" || operation === "remove"
              ? undefined
              : "Choose whether to grant or remove access.",
        },
      };
    }

    const [member, course] = await Promise.all([
      principal.client.from("members").select("id").eq("email", email).maybeSingle(),
      principal.client.from("courses").select("id, title").eq("slug", slug).maybeSingle(),
    ]);
    if (member.error || course.error) return unavailable;
    if (!member.data)
      return {
        kind: "error",
        fields: { email: "Invite this person before assigning course access." },
      };
    if (!course.data) return { kind: "error", message: "Choose an available course." };
    const memberId = member.data.id;
    const courseId = course.data.id;

    if (operation === "grant") {
      const change =
        scope === "student"
          ? await principal.client
              .from("enrollments")
              .insert({ course_id: courseId, student_id: memberId })
          : await principal.client
              .from("instructor_assignments")
              .insert({ course_id: courseId, instructor_id: memberId });
      if (change.error?.code === "42501") {
        return {
          kind: "error",
          message: `Verify your Admin role and grant this person the ${roles[scope]} role first.`,
        };
      }
      if (change.error && change.error.code !== "23505") return unavailable;
    } else {
      const change =
        scope === "student"
          ? await principal.client
              .from("enrollments")
              .delete()
              .eq("course_id", courseId)
              .eq("student_id", memberId)
          : await principal.client
              .from("instructor_assignments")
              .delete()
              .eq("course_id", courseId)
              .eq("instructor_id", memberId);
      if (change.error) return unavailable;
    }

    revalidatePath("/admin/access");
    revalidatePath("/courses");
    revalidatePath("/instructor");
    return {
      kind: "success",
      message: `${scope === "student" ? "Enrollment" : "Instructor assignment"} ${operation === "grant" ? "added" : "removed"} for ${email}.`,
    };
  } catch {
    return unavailable;
  }
}
