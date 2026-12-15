import type { ExecutionResult, SubmissionResult, TestCase } from "../types/workbench";
type Input = {
  languageId: number;
  sourceCode: string;
  stdin: string;
  timeMs: number;
  memoryMb: number;
  driverCode?: string;
};
export function runCode(input: Input): Promise<ExecutionResult>;
export function gradeCode(input: Input, cases: TestCase[]): Promise<SubmissionResult>;
