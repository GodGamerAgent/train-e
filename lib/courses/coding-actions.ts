"use server";

import { currentPrincipal, scopedCourse } from "@/lib/access/server";
import { codingLimits, type CodingRun } from "./coding";
import { isLevelId } from "./outline";

async function scope(slug: string, levelId: string, activityId: string) {
  if (!isLevelId(levelId) || !isLevelId(activityId)) return null;
  const principal = await currentPrincipal(true);
  const course = principal && (await scopedCourse(principal, "student", slug));
  return principal && course
    ? {
        client: principal.client,
        args: { p_course: course.id, p_level: levelId, p_activity: activityId },
      }
    : null;
}

export async function listCodingRuns(slug: string, levelId: string, activityId: string) {
  const activity = await scope(slug, levelId, activityId);
  if (!activity) return null;
  const { data, error } = await activity.client.rpc("student_coding_runs", activity.args);
  return error || !Array.isArray(data) ? null : (data as unknown as CodingRun[]);
}

export async function enqueueCodingRun(
  slug: string,
  levelId: string,
  activityId: string,
  code: string,
  mode: "samples" | "submit",
) {
  if (typeof code !== "string" || !code.trim() || code.length > codingLimits.code) return null;
  const activity = await scope(slug, levelId, activityId);
  if (!activity) return null;
  const { data, error } = await activity.client.rpc("student_enqueue_code", {
    ...activity.args,
    p_code: code,
    p_mode: mode,
  });
  return error ? null : (data as unknown as CodingRun);
}
