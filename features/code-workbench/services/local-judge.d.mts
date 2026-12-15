import type { CodingCase, CodingVerdict } from "@/lib/courses/coding";
export function interpret(input: {
  mode: "samples" | "submit" | "run";
  code: string;
  cases: CodingCase[];
}): Promise<{
  verdict: CodingVerdict;
  sampleResults: { verdict: CodingVerdict; output?: string; error?: string; timeMs?: number }[];
}>;
