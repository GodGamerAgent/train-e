"use server";

import { revalidatePath } from "next/cache";
import { currentPrincipal, scopedCourse } from "@/lib/access/server";
import { type FormResult, formValue } from "@/lib/auth/forms";
import {
  type AssessmentAttempt,
  type AssessmentGradeResult,
  gradeAssessmentLocally,
  type SubmittedAnswers,
} from "./content";
import { isLevelId, limits, parseOutline } from "./outline";

export type DraftResult = FormResult & {
  revision?: number;
  publishedVersion?: number;
};

export async function saveDraft(
  slug: string,
  _previous: DraftResult,
  form: FormData,
): Promise<DraftResult> {
  try {
    const principal = await currentPrincipal(true);
    const course = principal && (await scopedCourse(principal, "instructor", slug));
    if (!principal || !course)
      return {
        kind: "error",
        message: "You don’t have permission to make this change.",
      };

    const title = formValue(form, "title").trim();
    if (!title || Array.from(title).length > limits.title) {
      return {
        kind: "error",
        fields: {
          title: title ? "Use 160 characters or fewer." : "Enter a working title.",
        },
      };
    }

    const raw = formValue(form, "outline");
    const revision = formValue(form, "revision");
    const intent = formValue(form, "intent");
    if (
      !/^\d{1,9}$/.test(revision) ||
      (intent !== "save" && intent !== "publish") ||
      new TextEncoder().encode(raw).length > limits.bytes
    ) {
      return {
        kind: "error",
        message: "The draft could not be read or is too large to save.",
      };
    }
    const publishing = intent === "publish";
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return {
        kind: "error",
        message: "The outline could not be read. Your edits are still here.",
      };
    }
    const outline = parseOutline(input, publishing);
    if (!outline) {
      return {
        kind: "error",
        message: publishing
          ? "Name every item and add at least one milestone with a level in each milestone."
          : "Name every milestone, level, and activity before saving.",
      };
    }
    if (publishing) {
      for (const milestone of outline) {
        for (const level of milestone.levels) {
          for (const activity of level.activities) {
            for (const [index, question] of (activity.assessment?.questions ?? []).entries()) {
              const label = `“${activity.title}”, question ${index + 1}`;
              if (question.blankAnswers?.some((answers) => !answers.some((answer) => answer.trim()))) {
                return { kind: "error", message: `${label} needs an accepted answer for every blank.` };
              }
              if (question.matchPairs) {
                const pairs = question.matchPairs;
                const choices = pairs.map((pair) => pair.right.trim().toLowerCase());
                if (pairs.some((pair) => !pair.left.trim() || !pair.right.trim()) ||
                  new Set(choices).size !== choices.length) {
                  return { kind: "error", message: `${label} needs a label and a unique match for every item.` };
                }
              }
            }
          }
        }
      }
    }
    const { data, error } = await principal.client.rpc("edit_course_draft", {
      p_course: course.id,
      p_revision: Number(revision),
      p_title: title,
      p_outline: outline,
      p_publish: publishing,
    });
    if (error?.code === "40001")
      return {
        kind: "error",
        message:
          "This draft changed elsewhere. Your edits are still here. Open the course in another tab and choose Edit course to compare before reloading.",
      };
    if (error?.code === "42501")
      return {
        kind: "error",
        message: "You don’t have permission to make this change.",
      };
    if (
      error ||
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      typeof data.revision !== "number"
    ) {
      return {
        kind: "error",
        message: "Train-e could not save the draft. Try again.",
      };
    }

    revalidatePath(`/instructor/courses/${slug}`);
    revalidatePath(`/instructor/courses/${slug}/preview`);
    revalidatePath(`/courses/${slug}`);
    if (publishing) {
      revalidatePath("/courses");
      revalidatePath("/admin/access");
    }
    const version = typeof data.publishedVersion === "number" ? data.publishedVersion : undefined;
    return {
      kind: "success",
      revision: data.revision,
      publishedVersion: version,
      message: version ? `Version ${version} published.` : "Draft saved.",
    };
  } catch {
    return {
      kind: "error",
      message: "Train-e could not save the draft. Try again.",
    };
  }
}

export type GradeActionResult =
  | { kind: "success"; grade: AssessmentGradeResult; attemptId?: string }
  | { kind: "error"; message: string };

export async function gradePublishedActivity(
  slug: string,
  levelId: string,
  activityId: string,
  answers: SubmittedAnswers,
  attemptId: string,
): Promise<GradeActionResult> {
  try {
    if (!isLevelId(levelId) || !isLevelId(activityId) || !isLevelId(attemptId)) {
      return { kind: "error", message: "The selected activity could not be verified." };
    }
    const principal = await currentPrincipal(true);
    if (!principal) {
      return { kind: "error", message: "Sign in to check your answers." };
    }

    const [enrolled, assigned] = await Promise.all([
      scopedCourse(principal, "student", slug),
      scopedCourse(principal, "instructor", slug),
    ]);

    if (enrolled) {
      const { data, error } = await principal.client.rpc("student_grade_activity", {
        p_course: enrolled.id,
        p_level: levelId,
        p_activity: activityId,
        p_answers: answers,
        p_attempt_id: attemptId,
      });
      if (error || !data || typeof data !== "object" || Array.isArray(data)) {
        return {
          kind: "error",
          message:
            error?.code === "42501"
              ? "This level is locked or unavailable."
              : "Could not grade your answers right now. Try again.",
        };
      }
      return { kind: "success", grade: data as unknown as AssessmentGradeResult, attemptId };
    }

    if (assigned) {
      const { data, error } = await principal.client
        .from("course_versions")
        .select("outline")
        .eq("course_id", assigned.id)
        .order("number", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error || !data) {
        return { kind: "error", message: "No published version is available to grade." };
      }
      const outline = parseOutline(data.outline);
      const firstLevel = outline?.[0]?.levels[0];
      const activity =
        firstLevel?.id === levelId
          ? firstLevel.activities.find((item) => item.id === activityId)
          : undefined;
      if (!activity?.assessment) {
        return { kind: "error", message: "This assessment is not available in the open level." };
      }
      return { kind: "success", grade: gradeAssessmentLocally(activity.assessment, answers) };
    }

    return { kind: "error", message: "You don’t have permission to check answers in this course." };
  } catch {
    return { kind: "error", message: "Could not grade your answers right now. Try again." };
  }
}

export async function listPublishedAttempts(
  slug: string,
  levelId: string,
  activityId: string,
  before?: string,
): Promise<AssessmentAttempt[] | null> {
  if (!isLevelId(levelId) || !isLevelId(activityId) || (before && !isLevelId(before))) return null;
  try {
    const principal = await currentPrincipal(true);
    const course = principal && (await scopedCourse(principal, "student", slug));
    if (!principal || !course) return null;
    const { data, error } = await principal.client.rpc("student_quiz_attempts", {
      p_course: course.id,
      p_level: levelId,
      p_activity: activityId,
      p_before: before,
    });
    if (error) return null;
    return data.map(({ id, submitted_at, grade }) => ({
      id,
      submittedAt: submitted_at,
      grade: grade as unknown as AssessmentGradeResult,
    }));
  } catch {
    return null;
  }
}

export async function revealAssessmentHint(
  slug: string,
  levelId: string,
  activityId: string,
  questionId: string,
) {
  if (![levelId, activityId, questionId].every(isLevelId)) return null;
  const principal = await currentPrincipal(true);
  const course = principal && (await scopedCourse(principal, "student", slug));
  if (!principal || !course) return null;
  const { data, error } = await principal.client.rpc("student_assessment_hint", {
    p_course: course.id,
    p_level: levelId,
    p_activity: activityId,
    p_question: questionId,
  });
  return error ? null : data;
}

export async function loadInitialAssessment(slug: string, levelId: string, activityId: string) {
  if (![levelId, activityId].every(isLevelId)) return null;
  const principal = await currentPrincipal(true);
  const course = principal && (await scopedCourse(principal, "student", slug));
  if (!principal || !course) return null;
  const { data, error } = await principal.client.rpc("student_initial_assessment", {
    p_course: course.id,
    p_level: levelId,
    p_activity: activityId,
  });
  if (error) throw new Error("Could not load the initial test.");
  return data as { id: string; answers: SubmittedAnswers; grade: AssessmentGradeResult } | null;
}
export async function finishLesson(slug: string, levelId: string, activityId: string, mode: "button" | "script") {
  if (!isLevelId(levelId) || !isLevelId(activityId)) return null;
  const principal = await currentPrincipal(true);
  const course = principal && await scopedCourse(principal, "student", slug);
  if (!principal || !course) return null;
  const { data, error } = await principal.client.rpc("student_finish_lesson", {
    p_course: course.id, p_level: levelId, p_activity: activityId, p_mode: mode,
  });
  if (error || !data || typeof data !== "object" || !("completed" in data)) return null;
  revalidatePath(`/courses/${slug}`);
  revalidatePath(`/courses/${slug}/levels/${levelId}`);
  return { completed: data.completed === true };
}
