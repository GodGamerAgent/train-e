"use server";

import { revalidatePath } from "next/cache";
import { currentPrincipal, scopedCourse } from "@/lib/access/server";
import type { SubmittedAnswers } from "./content";
import type { EvaluationAttempt } from "./evaluation";

export async function evaluationHistory(slug: string, level: string, activity: string) {
  const principal = await currentPrincipal(true);
  const course = principal && (await scopedCourse(principal, "student", slug));
  if (!principal || !course) return null;
  const { data, error } = await principal.client.rpc("evaluation_history", {
    p_course: course.id,
    p_level: level,
    p_activity: activity,
  });
  return !error && Array.isArray(data) ? (data as unknown as EvaluationAttempt[]) : null;
}

export async function startEvaluation(
  slug: string,
  level: string,
  activity: string,
  attempt: string,
) {
  const principal = await currentPrincipal(true);
  const course = principal && (await scopedCourse(principal, "student", slug));
  if (!principal || !course) return { error: "Activity unavailable." };
  const { data, error } = await principal.client.rpc("start_evaluation", {
    p_course: course.id,
    p_level: level,
    p_activity: activity,
    p_id: attempt,
  });
  return error
    ? { error: error.code === "22023" ? "Attempt limit reached." : "Could not start the attempt." }
    : { attempt: data as unknown as EvaluationAttempt };
}

export async function saveEvaluation(
  slug: string,
  id: string,
  revision: number,
  answers: SubmittedAnswers,
  code: Record<string, string>,
  submit: boolean,
) {
  const principal = await currentPrincipal(true);
  if (!principal) return { error: "Sign in to save your work." };
  const { data, error } = await principal.client.rpc("save_evaluation", {
    p_id: id,
    p_revision: revision,
    p_answers: answers,
    p_code: code,
    p_submit: submit,
  });
  if (error)
    return {
      error:
        error.code === "40001"
          ? "This attempt changed in another tab. Reopen it before continuing."
          : error.code === "22023" && submit
            ? "Complete all questions before submitting."
            : "Could not save your work. Try again.",
    };
  const attempt = data as unknown as EvaluationAttempt;
  if (attempt.state !== "working") revalidatePath(`/courses/${slug}`);
  return { attempt };
}

export async function evaluationSamples(attempt: string, coding: string, source: string) {
  const principal = await currentPrincipal(true);
  if (!principal) return false;
  const { error } = await principal.client.rpc("run_evaluation_samples", {
    p_id: attempt,
    p_coding: coding,
    p_source: source,
  });
  return !error;
}

export async function revealEvaluationHint(attempt: string, item: string, kind: "quiz" | "coding") {
  const principal = await currentPrincipal(true);
  if (!principal) return null;
  const { data, error } = await principal.client.rpc("reveal_evaluation_hint", {
    p_attempt: attempt,
    p_item: item,
    p_kind: kind,
  });
  return error ? null : data;
}
