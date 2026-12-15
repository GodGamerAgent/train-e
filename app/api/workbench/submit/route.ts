import { gradeCode } from "@/features/code-workbench/services/judge.mjs";
import { loadScopedProblem } from "@/features/code-workbench/services/problems";
import {
  prepare,
  responseError,
  session,
  WorkbenchError,
} from "@/features/code-workbench/services/request";

export async function POST(request: Request) {
  try {
    const { principal, input, args, body, problem } = await prepare(request);
    if (args) {
      const { data, error } = await principal.client.rpc("student_workbench_enqueue", {
        ...args,
        p_code: input.sourceCode,
        p_language_id: input.languageId,
        p_mode: body.mode === "samples" ? "samples" : "submit",
      });
      if (error || !data)
        throw new WorkbenchError(
          "Could not queue this submission.",
          error?.code === "40001" ? 409 : 503,
        );
      return Response.json({ job: data }, { status: 202 });
    }
    if (!problem) throw new WorkbenchError("Problem unavailable.", 404);
    const submission = await gradeCode(input, problem.cases);
    return Response.json(submission);
  } catch (error) {
    return responseError(error);
  }
}

export async function GET(request: Request) {
  try {
    const principal = await session();
    const query = new URL(request.url).searchParams;
    const course = query.get("course") ?? "";
    const level = query.get("level") ?? "";
    const id = query.get("problemId") ?? "";
    const problem = await loadScopedProblem(principal, { course, level }, id);
    if (!problem) throw new WorkbenchError("This coding activity is unavailable.", 404);
    const { data, error } = await principal.client.rpc("student_coding_runs", {
      p_course: problem.courseId,
      p_level: level,
      p_activity: id,
    });
    if (error) throw new WorkbenchError("Could not load submissions.", 503);
    return Response.json({ runs: data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return responseError(error);
  }
}
