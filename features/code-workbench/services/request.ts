import "server-only";

import { currentPrincipal } from "@/lib/access/server";
import { isLevelId } from "@/lib/courses/outline";
import { languageKeys, languages, type ProblemScope } from "../types/workbench";
import { loadBankProblem, loadCourseDriver, loadScopedProblem } from "./problems";
import { judgeConfigured } from "./judge0.mjs";

export class WorkbenchError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function responseError(error: unknown) {
  const known = error instanceof WorkbenchError;
  return Response.json(
    { error: known ? error.message : "The workbench service is unavailable. Try again." },
    { status: known ? error.status : 503 },
  );
}

export async function readRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    throw new WorkbenchError("Origin is not allowed.", 403);
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new WorkbenchError("Send a JSON request.", 415);
  const reader = request.body?.getReader();
  if (!reader) throw new WorkbenchError("Missing request data.", 400);
  const buffers: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 512_000) {
      await reader.cancel();
      throw new WorkbenchError("Request is too large.", 413);
    }
    buffers.push(value);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(buffers).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid JSON");
    return body as Record<string, unknown>;
  } catch {
    throw new WorkbenchError("Invalid JSON request.", 400);
  }
}

export async function session() {
  const principal = await currentPrincipal(true);
  if (!principal) throw new WorkbenchError("Sign in to use the workbench.", 401);
  return principal;
}

export async function prepare(request: Request, requiresProblem = true, includeCourseDriver = false) {
  const principal = await session();
  const body = await readRequest(request);
  const { problemId, sourceCode, stdin = "", languageId, scope } = body;
  if (
    ((requiresProblem || scope !== undefined || problemId !== undefined) &&
      (typeof problemId !== "string" || !isLevelId(problemId))) ||
    typeof sourceCode !== "string" ||
    !sourceCode.trim() ||
    sourceCode.length > 12_000 ||
    typeof stdin !== "string" ||
    stdin.length > 12_000
  )
    throw new WorkbenchError("Provide a valid problem, source, and input.", 400);

  const language = languageKeys.find((key) => languages[key].judgeId === languageId);
  if (!language) throw new WorkbenchError("Unsupported language.", 400);
  if (language !== "javascript" && !judgeConfigured())
    throw new WorkbenchError("This language needs a configured Judge0 server.", 503);
  const input = {
    languageId: languages[language].judgeId,
    sourceCode,
    stdin,
    timeMs: 1000,
    memoryMb: 64,
  };

  if (typeof problemId !== "string")
    return { principal, input, language, body, context: null, args: null, problem: null };

  if (scope !== undefined) {
    if (
      !scope ||
      typeof scope !== "object" ||
      !("course" in scope) ||
      typeof scope.course !== "string" ||
      !("level" in scope) ||
      typeof scope.level !== "string"
    )
      throw new WorkbenchError("Invalid course context.", 400);
    const context: ProblemScope = { course: scope.course, level: scope.level };
    const problem = await loadScopedProblem(principal, context, problemId);
    if (!problem) throw new WorkbenchError("This coding activity is unavailable.", 404);
    return {
      principal,
      input: {
        ...input,
        driverCode: includeCourseDriver && language === "javascript"
          ? await loadCourseDriver(problem.courseId, problem.version, context.level, problemId)
          : undefined,
      },
      language,
      body,
      context,
      args: { p_course: problem.courseId, p_level: context.level, p_activity: problemId },
      problem: null,
    };
  }

  const problem = await loadBankProblem({ id: problemId });
  const template = problem?.templates[language];
  if (!problem || !template)
    throw new WorkbenchError("This problem or language is unavailable.", 404);
  return {
    principal,
    input: {
      ...input,
      timeMs: problem.timeMs,
      memoryMb: problem.memoryMb,
      driverCode: template.driverCode,
    },
    language,
    body,
    context: null,
    args: null,
    problem,
  };
}
