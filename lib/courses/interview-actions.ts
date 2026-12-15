"use server";

import { revalidatePath } from "next/cache";
import { currentPrincipal } from "@/lib/access/server";
import { isLevelId } from "./outline";

export async function assignInterviewer(_previous: string, form: FormData) {
  const principal = await currentPrincipal(true);
  const course = String(form.get("course") ?? "");
  const interviewer = String(form.get("interviewer") ?? "");
  if (!principal?.roles.includes("admin") || !isLevelId(course) || !isLevelId(interviewer))
    return "Select a course and interviewer.";
  const { error } = await principal.client.rpc("assign_course_interviewer", {
    p_course: course,
    p_interviewer: interviewer,
  });
  if (error) return "Could not assign the interviewer.";
  revalidatePath("/interviews");
  return "Interviewer assigned.";
}

export async function updateInterview(id: string, _previous: string, form: FormData) {
  const principal = await currentPrincipal(true);
  const action = String(form.get("intent") ?? "");
  const details = String(form.get("meeting") ?? "");
  const feedback = String(form.get("feedback") ?? "");
  const time = String(form.get("scheduled") ?? "");
  if (
    !principal?.roles.includes("interviewer") ||
    !isLevelId(id) ||
    !["schedule", "pass", "fail"].includes(action)
  )
    return "Interview unavailable.";
  const scheduled = time ? new Date(`${time}Z`) : null;
  if (
    action === "schedule" &&
    (!scheduled || !Number.isFinite(scheduled.getTime()) || !details.trim())
  )
    return "Enter a time and meeting details.";
  if (action !== "schedule" && !feedback.trim()) return "Enter feedback for the student.";
  const { error } = await principal.client.rpc("update_interview", {
    p_id: id,
    p_action: action,
    p_scheduled_at:
      scheduled && Number.isFinite(scheduled.getTime()) ? scheduled.toISOString() : null,
    p_meeting: details,
    p_feedback: feedback,
  });
  if (error)
    return "Could not save. Refresh to see whether the interview is still assigned and open.";
  revalidatePath("/interviews");
  revalidatePath("/courses/[slug]", "page");
  return "Interview updated.";
}
