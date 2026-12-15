import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Principal } from "@/lib/access/server";
import { scopedCourse } from "@/lib/access/server";
import { isLevelId, type PublishedLevel } from "@/lib/courses/outline";
import {
  languageKeys,
  type Problem,
  type ProblemScope,
  type PublicProblem,
} from "../types/workbench";

function workbenchService() {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error("Problem storage is unavailable.");
  return createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function bank() {
  return workbenchService().from("workbench_problems");
}

export function publicProblem(problem: Problem): PublicProblem {
  const { id, slug, title, difficulty, tags, statement, constraints, timeMs, memoryMb } = problem;
  return {
    id,
    slug,
    title,
    difficulty,
    tags,
    statement,
    constraints,
    timeMs,
    memoryMb,
    starters: Object.fromEntries(
      languageKeys.flatMap((key) =>
        problem.templates[key] ? [[key, problem.templates[key].starterCode]] : [],
      ),
    ),
    cases: problem.cases
      .filter((item) => !item.isHidden)
      .map(({ input, expectedOutput }) => ({ input, expectedOutput, isHidden: false })),
  };
}

export async function loadBankProblem(selector: { id: string } | { slug: string }) {
  const [key, value] = "id" in selector ? ["id", selector.id] : ["slug", selector.slug];
  const { data, error } = await bank().select("id, definition").eq(key, value).maybeSingle();
  if (error) throw new Error("Problem storage is unavailable.");
  return data ? { ...(data.definition as Omit<Problem, "id">), id: String(data.id) } : null;
}

export async function loadScopedProblem(
  principal: Principal,
  scope: ProblemScope,
  activityId: string,
) {
  if (!isLevelId(scope.level) || !isLevelId(activityId)) return null;
  const course = await scopedCourse(principal, "student", scope.course);
  if (!course) return null;
  const { data, error } = await principal.client.rpc("student_course", {
    p_course: course.id,
    p_level: scope.level,
  });
  if (error || !data) return null;
  const level = data as PublishedLevel;
  const activity = level.activities.find(({ id }) => id === activityId);
  return activity?.coding ? { courseId: course.id, activity, version: level.version } : null;
}

export async function loadCourseDriver(courseId: string, version: number, levelId: string, activityId: string) {
  const { data, error } = await workbenchService().rpc("workbench_course_driver", {
    p_course: courseId, p_version: version, p_level: levelId, p_activity: activityId,
  });
  if (error) throw new Error("Course script is unavailable.");
  return typeof data === "string" ? data : undefined;
}
