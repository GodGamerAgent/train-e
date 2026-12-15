import type { SubmissionResult } from "@/features/code-workbench/types/workbench";

export type CodingCase = { input: string; output: string };
export type CodingProblem = {
  statement: string;
  constraints: string;
  starter: string;
  driverCode?: string;
  xp: number;
  hint?: string;
  hintXpCost: number;
  samples: CodingCase[];
  hidden: CodingCase[];
};

export type StudentCodingProblem = Omit<CodingProblem, "hidden" | "hint" | "driverCode"> & { hasHint?: boolean };

export const codingLimits = { code: 12_000, text: 4_000, cases: 8, io: 2_000 };

export const blankCodingProblem: CodingProblem = {
  statement: "",
  constraints: "",
  starter: "// Read stdin and print the answer.\n",
  xp: 10,
  hintXpCost: 1,
  samples: [{ input: "", output: "" }],
  hidden: [{ input: "", output: "" }],
};

function parseCases(input: unknown): CodingCase[] | undefined {
  if (!Array.isArray(input) || input.length > codingLimits.cases) return undefined;
  const cases: CodingCase[] = [];
  for (const row of input) {
    if (
      !row ||
      typeof row.input !== "string" ||
      typeof row.output !== "string" ||
      row.input.length > codingLimits.io ||
      row.output.length > codingLimits.io
    )
      return undefined;
    cases.push({ input: row.input, output: row.output });
  }
  return cases;
}

export function parseCodingProblem(value: unknown, publishing: boolean): CodingProblem | undefined {
  if (!value || typeof value !== "object") return undefined;
  const problem = value as Partial<CodingProblem>;
  if (
    typeof problem.statement !== "string" ||
    problem.statement.length > codingLimits.text ||
    typeof problem.constraints !== "string" ||
    problem.constraints.length > codingLimits.text ||
    typeof problem.starter !== "string" ||
    problem.starter.length > codingLimits.code ||
    (problem.driverCode !== undefined &&
      (typeof problem.driverCode !== "string" || problem.driverCode.length > codingLimits.code)) ||
    typeof problem.xp !== "number" ||
    !Number.isInteger(problem.xp) ||
    problem.xp < 0 ||
    problem.xp > 1000 ||
    typeof problem.hintXpCost !== "number" ||
    !Number.isInteger(problem.hintXpCost) ||
    problem.hintXpCost < 0 ||
    problem.hintXpCost > problem.xp ||
    (problem.hint !== undefined &&
      (typeof problem.hint !== "string" || problem.hint.length > codingLimits.text))
  )
    return undefined;
  const samples = parseCases(problem.samples);
  const hidden = parseCases(problem.hidden);
  if (
    !samples ||
    !hidden ||
    (publishing && (!problem.statement.trim() || !samples.length || !hidden.length))
  )
    return undefined;
  return {
    statement: problem.statement,
    constraints: problem.constraints,
    starter: problem.starter,
    ...(problem.driverCode ? { driverCode: problem.driverCode } : {}),
    xp: problem.xp,
    hint: problem.hint,
    hintXpCost: problem.hintXpCost,
    samples,
    hidden,
  };
}

export type CodingVerdict =
  | "pending"
  | "accepted"
  | "wrong_answer"
  | "runtime_error"
  | "time_limit"
  | "compilation_error"

  | "judge_unavailable";
export type CodingRun = {
  id: string;
  mode: "samples" | "submit";
  languageId?: number;
  verdict: CodingVerdict;
  code: string;
  firstSubmission: boolean;
  xpEarned: number;
  hintXpDeduction: number;
  testResult?: SubmissionResult;
  sampleResults?: { verdict: CodingVerdict; output?: string }[];
};
