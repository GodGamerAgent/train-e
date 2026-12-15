"use server";

import { revalidatePath } from "next/cache";
import { currentPrincipal, scopedCourse } from "@/lib/access/server";
import { type AssignmentSubmission, isLevelId } from "./outline";

export async function submitAssignment(
  slug: string,
  level: string,
  activity: string,
  id: string,
  evidence: string,
  repository: string,
): Promise<AssignmentSubmission[] | null> {
  if (![level, activity, id].every(isLevelId)) return null;
  const principal = await currentPrincipal(true);
  const course = principal && (await scopedCourse(principal, "student", slug));
  if (!principal || !course) return null;
  const { data, error } = await principal.client.rpc("submit_manual_assignment", {
    p_course: course.id,
    p_level: level,
    p_activity: activity,
    p_id: id,
    p_evidence: evidence.trim(),
    p_repository: repository.trim(),
  });
  if (error || !Array.isArray(data)) return null;
  revalidatePath(`/courses/${slug}`);
  return data as AssignmentSubmission[];
}

export async function reviewAssignment(
  slug: string,
  id: string,
  _previous: string,
  form: FormData,
) {
  const principal = await currentPrincipal(true);
  const course = principal && (await scopedCourse(principal, "instructor", slug));
  const status = form.get("decision");
  const feedback = form.get("feedback");
  if (
    !principal ||
    !course ||
    !isLevelId(id) ||
    (status !== "approved" && status !== "changes_requested") ||
    typeof feedback !== "string"
  )
    return "The review could not be saved.";
  if (status === "changes_requested" && !feedback.trim())
    return "Explain what the student should change.";
  const { error } = await principal.client.rpc("review_manual_assignment", {
    p_course: course.id,
    p_id: id,
    p_status: status,
    p_feedback: feedback.trim(),
  });
  if (error) return "The review could not be saved. Refresh to see the current status.";
  revalidatePath(`/instructor/courses/${slug}/reviews`);
  revalidatePath(`/courses/${slug}`);
  return "Review saved.";
}
