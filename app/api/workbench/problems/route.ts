import { bank, loadBankProblem, publicProblem } from "@/features/code-workbench/services/problems";
import {
  readRequest,
  responseError,
  session,
  WorkbenchError,
} from "@/features/code-workbench/services/request";
import { parseProblem } from "@/features/code-workbench/types/validation";
import { isLevelId } from "@/lib/courses/outline";

async function admin() {
  const principal = await session();
  if (!principal.roles.includes("admin"))
    throw new WorkbenchError("Administrator access is required.", 403);
}

export async function GET(request: Request) {
  try {
    const principal = await session();
    const query = new URL(request.url).searchParams;
    const id = query.get("id");
    if (query.has("edit") && !principal.roles.includes("admin"))
      throw new WorkbenchError("Administrator access is required.", 403);
    const headers = { "Cache-Control": "private, no-store" };
    if (id) {
      if (!isLevelId(id)) throw new WorkbenchError("Problem unavailable.", 404);
      const problem = await loadBankProblem({ id });
      if (!problem) throw new WorkbenchError("Problem unavailable.", 404);
      return Response.json(
        { problem: query.has("edit") ? problem : publicProblem(problem) },
        { headers },
      );
    }
    const { data, error } = await bank()
      .select("id, slug, title:definition->>title, difficulty:definition->>difficulty")
      .order("slug");
    if (error) throw new WorkbenchError("Could not load problems.", 503);
    return Response.json({ problems: data }, { headers });
  } catch (error) {
    return responseError(error);
  }
}

async function save(request: Request, updating: boolean) {
  try {
    await admin();
    const body = await readRequest(request);
    const definition = parseProblem(body);
    if (!definition)
      throw new WorkbenchError(
        "Enter valid metadata, at least one language, and both a public sample and a hidden test.",
        422,
      );
    const row = { slug: definition.slug, definition };
    const id = body.id;
    if (updating && (typeof id !== "string" || !isLevelId(id)))
      throw new WorkbenchError("Problem unavailable.", 404);
    const query = updating ? bank().update(row).eq("id", id) : bank().insert(row);
    const { data, error } = await query.select("id, slug").maybeSingle();
    if (error?.code === "23505") throw new WorkbenchError("That slug is already in use.", 409);
    if (error) throw new WorkbenchError("Could not save the problem.", 503);
    if (!data) throw new WorkbenchError("Problem unavailable.", 404);
    return Response.json({ problem: data }, { status: updating ? 200 : 201 });
  } catch (error) {
    return responseError(error);
  }
}

export function POST(request: Request) {
  return save(request, false);
}
export function PUT(request: Request) {
  return save(request, true);
}
