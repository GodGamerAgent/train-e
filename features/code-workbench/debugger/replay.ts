import type { DebugStep, Language } from "../types/workbench";

export const traceLanguages = ["python"] as const satisfies readonly Language[];

export function nextBreakpoint(
  steps: readonly DebugStep[],
  current: number,
  breakpoints: readonly number[],
) {
  const next = steps.findIndex((step, index) => index > current && breakpoints.includes(step.line));
  return next < 0 ? Math.max(0, steps.length - 1) : next;
}
