import type { ExecutionResult, SubmissionResult, TestCase } from "../types/workbench";
type JudgeInput = {
  languageId: number;
  source: string;
  stdin: string;
  timeMs: number;
  memoryMb: number;
  outputLimit?: number;
};
export function judgeConfigured(): boolean;
export function executeJudge0(input: JudgeInput): Promise<ExecutionResult>;
export function submitJudge0(input: JudgeInput, cases: TestCase[]): Promise<SubmissionResult>;
export function summarize(executions: ExecutionResult[], cases: TestCase[]): SubmissionResult;
export function mergeSource(
  sourceCode: string,
  driverCode: string | undefined,
  languageId: number,
): string;
