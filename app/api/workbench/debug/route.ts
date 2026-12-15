import { tracers } from "@/features/code-workbench/debugger/tracers";
import { executeJudge0, judgeConfigured } from "@/features/code-workbench/services/judge0.mjs";
import { prepare, responseError, WorkbenchError } from "@/features/code-workbench/services/request";

export async function POST(request: Request) {
  try {
    const { language, input } = await prepare(request, false);
    const tracer = tracers[language];
    if (!tracer) throw new WorkbenchError("Trace replay is available for Python 3.", 422);
    if (!judgeConfigured())
      throw new WorkbenchError("Configure Judge0 to use the Python debugger.", 503);
    const execution = await executeJudge0({
      ...input,
      source: tracer.instrument(input.sourceCode),
      outputLimit: 480_000,
      timeMs: Math.max(input.timeMs, 1000),
    });
    if (execution.status !== "Accepted") {
      return Response.json({ steps: [], execution: { ...execution, stdout: "" } });
    }
    const trace = tracer.read(execution.stdout);
    return Response.json({
      steps: trace.steps,
      truncated: trace.truncated,
      execution: {
        ...execution,
        stdout: trace.stdout,
        stderr: trace.failure,
        status: trace.failure.startsWith("SyntaxError")
          ? "Compilation error"
          : trace.failure
            ? "Runtime error"
            : "Accepted",
      },
    });
  } catch (error) {
    return responseError(error);
  }
}
