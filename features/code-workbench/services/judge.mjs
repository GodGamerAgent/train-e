import { executeJudge0, judgeConfigured, mergeSource, submitJudge0, summarize } from "./judge0.mjs";
import { interpret } from "./local-judge.mjs";

const localStatus = {
  accepted: "Accepted",
  wrong_answer: "Wrong answer",
  runtime_error: "Runtime error",
  time_limit: "Time limit exceeded",
  judge_unavailable: "Judge unavailable",
};

export const queueStatus = {
  Accepted: "accepted",
  "Wrong answer": "wrong_answer",
  "Runtime error": "runtime_error",
  "Time limit exceeded": "time_limit",
  "Compilation error": "compilation_error",
  "Judge unavailable": "judge_unavailable",
};

const empty = {
  status: "Judge unavailable",
  stdout: "",
  stderr: "",
  compileOutput: "",
  timeMs: null,
  memoryKb: null,
  exitCode: null,
};

export async function runCode(input) {
  if (judgeConfigured()) {
    const response = await executeJudge0({
      ...input,
      source: mergeSource(input.sourceCode, input.driverCode, input.languageId),
    });
    if (input.driverCode)
      return {
        ...response,
        stderr: response.stderr ? "The program failed while running the configured driver." : "",
        compileOutput: response.compileOutput
          ? "Compilation failed with the configured driver."
          : "",
      };
    return { ...response, sourceLineOffset: input.languageId === 63 ? 1 : 0 };
  }
  if (input.languageId !== 63) throw new Error("Configure Judge0 to run this language.");
  const { verdict, sampleResults } = await interpret({
    mode: "run",
    code: input.driverCode ? mergeSource(input.sourceCode, input.driverCode, 0) : input.sourceCode,
    cases: [{ input: input.stdin, output: "" }],
  });
  const result = sampleResults[0];
  return {
    ...empty,
    status: localStatus[verdict] ?? empty.status,
    stdout: result?.output ?? "",
    stderr:
      input.driverCode && result?.error
        ? "The program failed while running the configured driver."
        : (result?.error ?? ""),
    timeMs: result?.timeMs ?? null,
    exitCode: verdict === "accepted" ? 0 : verdict === "runtime_error" ? 1 : null,
  };
}

export async function gradeCode(input, cases) {
  if (judgeConfigured())
    return submitJudge0(
      { ...input, source: mergeSource(input.sourceCode, input.driverCode, input.languageId) },
      cases,
    );
  if (input.languageId !== 63) throw new Error("Configure Judge0 to submit this language.");
  const response = await interpret({
    mode: "grade",
    code: input.driverCode ? mergeSource(input.sourceCode, input.driverCode, 0) : input.sourceCode,
    cases: cases.map(({ input, expectedOutput }) => ({ input, output: expectedOutput })),
  });
  return summarize(
    cases.map((_, index) => {
      const result = response.sampleResults[index];
      return {
        ...empty,
        status: localStatus[result?.verdict] ?? empty.status,
        stdout: result?.output ?? "",
        timeMs: result?.timeMs ?? null,
      };
    }),
    cases,
  );
}
