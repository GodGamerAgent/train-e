import { type CodingProblem, parseCodingProblem, type StudentCodingProblem } from "./coding";
import type { AssessmentGradeResult, SubmittedAnswers } from "./content";

export type EvaluationCoding = {
  id: string;
  title: string;
  kind: "coding";
  required: boolean;
  points: number;
  coding: CodingProblem;
};
export type Evaluation = {
  xp: number;
  passPercent: number;
  durationMinutes: number;
  attemptLimit: number;
  sampleRuns: boolean;
  release: "immediate" | "score" | "scheduled";
  releaseAt?: string;
  coding: EvaluationCoding[];
};
export type StudentEvaluation = Omit<Evaluation, "coding"> & {
  coding: Array<Omit<EvaluationCoding, "coding"> & { coding: StudentCodingProblem }>;
};
export type EvaluationAttempt = {
  id: string;
  cycle: number;
  state: "working" | "grading" | "passed" | "failed" | "unavailable";
  revision: number;
  deadline?: string;
  serverNow: string;
  answers: SubmittedAnswers;
  code: Record<string, string>;
  grade?: AssessmentGradeResult;
  score?: number;
  possible?: number;
  xp: number;
  codingResults?: Record<string, string>;
  sampleResults?: Record<
    string,
    { verdict: string; cases?: { verdict: string; output?: string }[] }
  >;
};

export const defaultEvaluation: Evaluation = {
  xp: 0,
  passPercent: 70,
  durationMinutes: 30,
  attemptLimit: 1,
  sampleRuns: false,
  release: "immediate",
  coding: [],
};

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function parseEvaluation(
  value: unknown,
  publishing: boolean,
  validId: (id: string) => boolean,
): Evaluation | null {
  if (
    !object(value) ||
    !integer(value.xp, 0, 1000) ||
    !integer(value.passPercent, 1, 100) ||
    !integer(value.durationMinutes, 1, 180) ||
    !integer(value.attemptLimit, 1, 10) ||
    typeof value.sampleRuns !== "boolean" ||
    !Array.isArray(value.coding) ||
    value.coding.length > 8 ||
    (value.release !== "immediate" && value.release !== "score" && value.release !== "scheduled")
  )
    return null;
  if (
    value.release === "scheduled" &&
    (typeof value.releaseAt !== "string" || !Number.isFinite(Date.parse(value.releaseAt)))
  )
    return null;
  const tasks: EvaluationCoding[] = [];
  for (const task of value.coding) {
    if (
      !object(task) ||
      typeof task.id !== "string" ||
      !validId(task.id) ||
      tasks.some(({ id }) => id === task.id) ||
      typeof task.title !== "string" ||
      !task.title.trim() ||
      task.title.length > 160 ||
      !integer(task.points, 1, 1000)
    )
      return null;
    const coding = parseCodingProblem(task.coding, publishing);
    if (!coding) return null;
    tasks.push({
      id: task.id,
      title: task.title,
      kind: "coding",
      required: true,
      points: task.points,
      coding,
    });
  }
  return {
    xp: value.xp,
    passPercent: value.passPercent,
    durationMinutes: value.durationMinutes,
    attemptLimit: value.attemptLimit,
    sampleRuns: value.sampleRuns,
    release: value.release,
    releaseAt: typeof value.releaseAt === "string" ? value.releaseAt : undefined,
    coding: tasks,
  };
}

export function studentEvaluation(config: Evaluation): StudentEvaluation {
  return {
    ...config,
    coding: config.coding.map((task) => {
      const { statement, constraints, starter, samples, hint, hintXpCost } = task.coding;
      return {
        ...task,
        coding: {
          statement,
          constraints,
          starter,
          samples,
          xp: 0,
          hintXpCost: Math.min(task.points, hintXpCost),
          hasHint: Boolean(hint?.trim()),
        },
      };
    }),
  };
}
