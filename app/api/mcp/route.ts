import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/access/database.types";
import { type Activity, isLevelId, parseOutline } from "@/lib/courses/outline";
import { isCourseSlug } from "@/lib/access/forms";

const protocol = "2025-03-26";
const headers = { "Cache-Control": "no-store" };
const string = { type: "string" };
const integer = { type: "integer" };
const requiredDraft = ["course", "levelId", "revision"];
const draftFields = { course: string, levelId: string, revision: integer };
const tools = [
  {
    name: "list_editable_levels",
    description: "List assigned course drafts and editable level IDs.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_course_draft",
    description: "Read a course draft and its current revision.",
    inputSchema: { type: "object", properties: { course: string }, required: ["course"] },
  },
  {
    name: "save_lesson_draft",
    description:
      "Create or update a lesson with HTML, CSS, JavaScript, completion XP, and finish behavior.",
    inputSchema: {
      type: "object",
      properties: {
        ...draftFields,
        lessonId: string,
        title: string,
        html: string,
        css: string,
        js: string,
        xp: integer,
        finishMode: { type: "string", enum: ["button", "script"] },
        required: { type: "boolean" },
      },
      required: [...requiredDraft, "title", "html", "css", "js", "xp", "finishMode"],
    },
  },
  {
    name: "attach_exercises",
    description:
      "Attach existing exercises or create new quizzes and JavaScript coding problems with separate XP.",
    inputSchema: {
      type: "object",
      properties: {
        ...draftFields,
        lessonId: string,
        exercises: {
          type: "array",
          maxItems: 24,
          items: {
            type: "object",
            properties: {
              activityId: string,
              required: { type: "boolean" },
              title: string,
              kind: { type: "string", enum: ["quiz", "coding"] },
              assessment: {
                type: "object",
                description:
                  "Quiz questions with id, type, prompt, points (XP), and the matching answer key fields.",
              },
              coding: {
                type: "object",
                description:
                  "statement, constraints, starter, xp, hintXpCost, samples and hidden arrays of input/output cases; optional driverCode.",
              },
            },
            required: ["required"],
          },
        },
      },
      required: [...requiredDraft, "lessonId", "exercises"],
    },
  },
];

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function dbClient() {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error("Draft services are unavailable.");
  return createClient<Database>(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function packet(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Request body is required.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let source = "";
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.byteLength;
    if (size > 1_000_000) {
      await reader.cancel();
      throw new Error("Request is too large.");
    }
    source += decoder.decode(next.value, { stream: true });
  }
  return JSON.parse(source + decoder.decode()) as unknown;
}

type Draft = { title: string; revision: number; outline: unknown };

function applyLesson(level: { activities: Activity[] }, args: Record<string, unknown>) {
  if (
    typeof args.title !== "string" ||
    typeof args.html !== "string" ||
    typeof args.css !== "string" ||
    typeof args.js !== "string" ||
    typeof args.xp !== "number" ||
    (args.finishMode !== "script" && args.finishMode !== "button")
  )
    throw new Error("Complete the lesson fields.");
  const active = level.activities.find(({ id }) => id === args.lessonId);
  if (args.lessonId !== undefined && active?.kind !== "lesson")
    throw new Error("Lesson not found in the selected level.");
  const interactive = active?.blocks?.find(({ type }) => type === "interactive");
  const block = {
    id: interactive?.id ?? randomUUID(),
    type: "interactive" as const,
    files: { html: args.html, css: args.css, js: args.js },
  };
  const activity: Activity = {
    id: active?.id ?? randomUUID(),
    kind: "lesson",
    title: args.title,
    xp: args.xp,
    finishMode: args.finishMode,
    required: typeof args.required === "boolean" ? args.required : (active?.required ?? true),
    exercises: active?.exercises,
    blocks: interactive
      ? (active?.blocks ?? []).map((item) => (item.id === interactive.id ? block : item))
      : [...(active?.blocks ?? []), block],
  };
  level.activities = active
    ? level.activities.map((item) => (item.id === active.id ? activity : item))
    : [...level.activities, activity];
  return activity.id;
}

function attachExercises(level: { activities: Activity[] }, args: Record<string, unknown>) {
  const lesson = level.activities.find(({ id, kind }) => id === args.lessonId && kind === "lesson");
  if (!lesson || !Array.isArray(args.exercises) || args.exercises.length > 24)
    throw new Error("Choose a lesson and valid exercises.");
  const exercises = [...(lesson.exercises ?? [])];
  for (const entry of args.exercises) {
    if (!record(entry) || typeof entry.required !== "boolean")
      throw new Error("Give each exercise a required setting.");
    let task = level.activities.find(({ id }) => id === entry.activityId);
    if (!task && entry.activityId === undefined) {
      if ((entry.kind !== "quiz" && entry.kind !== "coding") || typeof entry.title !== "string")
        throw new Error("Give the new exercise a title and type.");
      const quiz = entry.kind === "quiz" ? entry.assessment : undefined;
      const coding = entry.kind === "coding" ? entry.coding : undefined;
      if ((entry.kind === "quiz" && !record(quiz)) || (entry.kind === "coding" && !record(coding)))
        throw new Error("Provide the exercise definition.");
      task = {
        id: randomUUID(),
        title: entry.title,
        kind: entry.kind,
        required: false,
        ...(quiz ? { assessment: quiz as Activity["assessment"] } : {}),
        ...(coding ? { coding: coding as Activity["coding"] } : {}),
      };
      level.activities.push(task);
    }
    if (!task || (task.kind !== "quiz" && task.kind !== "coding"))
      throw new Error("Exercise not found in the selected level.");
    const existing = exercises.find(({ activityId }) => activityId === task?.id);
    if (existing) existing.required = entry.required;
    else exercises.push({ activityId: task.id, required: entry.required });
  }
  lesson.exercises = exercises;
  return lesson.id;
}

export async function POST(request: Request) {
  const bearer = request.headers
    .get("authorization")
    ?.match(/^Bearer (train_e_[0-9a-f]{64})$/i)?.[1];
  if (!bearer)
    return Response.json(
      { error: "Instructor bearer token required." },
      {
        status: 401,
        headers: { ...headers, "WWW-Authenticate": "Bearer" },
      },
    );
  const origin = request.headers.get("origin");
  if (origin && origin !== process.env.TRAIN_E_SITE_URL && origin !== new URL(request.url).origin) {
    return Response.json({ error: "Origin denied." }, { status: 403, headers });
  }
  const digest = createHash("sha256").update(bearer).digest("hex");
  const db = dbClient();
  const auth = await db.rpc("instructor_draft_tool", {
    p_digest: digest,
    p_operation: "authenticate",
  });
  if (auth.error)
    return Response.json(
      { error: "Instructor token could not be verified." },
      {
        status: auth.error.code === "28000" ? 401 : 503,
        headers,
      },
    );
  let id: string | number | null = null;
  const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id, result }, { headers });
  const problem = (code: number, message: string) =>
    Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { headers });
  try {
    const body = await packet(request);
    if (!record(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string")
      return problem(-32600, "Invalid request.");
    if (typeof body.id === "string" || typeof body.id === "number") id = body.id;
    if (body.method === "notifications/initialized")
      return new Response(null, { status: 202, headers });
    if (body.method === "initialize")
      return reply({
        protocolVersion: protocol,
        capabilities: { tools: {} },
        serverInfo: { name: "Train-e instructor tools", version: "1.0.0" },
      });
    if (body.method === "ping") return reply({});
    if (body.method === "tools/list") return reply({ tools });
    if (
      body.method !== "tools/call" ||
      !record(body.params) ||
      typeof body.params.name !== "string"
    )
      return problem(-32601, "Method not available.");
    const name = body.params.name;
    const args = record(body.params.arguments) ? body.params.arguments : {};
    const output = (value: unknown) =>
      reply({ content: [{ type: "text", text: JSON.stringify(value) }] });
    if (name === "list_editable_levels") {
      const list = await db.rpc("instructor_draft_tool", { p_digest: digest, p_operation: "list" });
      if (list.error) throw new Error("Could not list assigned drafts.");
      return output(list.data);
    }
    if (!["get_course_draft", "save_lesson_draft", "attach_exercises"].includes(name))
      return problem(-32601, "Tool not available.");
    if (typeof args.course !== "string" || !isCourseSlug(args.course))
      throw new Error("Choose an assigned course slug.");
    const read = await db.rpc("instructor_draft_tool", {
      p_digest: digest,
      p_operation: "read",
      p_slug: args.course,
    });
    if (read.error || !read.data) throw new Error("Assigned draft unavailable.");
    const draft = read.data as Draft;
    const link = new URL(
      `/instructor/courses/${args.course}/preview`,
      process.env.TRAIN_E_SITE_URL || request.url,
    ).href;
    if (name === "get_course_draft") return output({ ...draft, previewUrl: link });
    if (!Number.isSafeInteger(args.revision) || args.revision !== draft.revision)
      throw new Error("Draft revision changed. Read it again before saving.");
    if (typeof args.levelId !== "string" || !isLevelId(args.levelId))
      throw new Error("Choose an editable level ID.");
    const outline = parseOutline(draft.outline);
    const level = outline
      ?.flatMap((milestone) => milestone.levels)
      .find(({ id }) => id === args.levelId);
    if (!outline || !level) throw new Error("Editable level unavailable.");
    const lessonId =
      name === "save_lesson_draft" ? applyLesson(level, args) : attachExercises(level, args);
    const validated = parseOutline(outline);
    if (!validated)
      throw new Error("The draft exceeds the allowed limits or has an invalid lesson or exercise.");
    const saved = await db.rpc("instructor_draft_tool", {
      p_digest: digest,
      p_operation: "save",
      p_slug: args.course,
      p_revision: draft.revision,
      p_outline: validated as Json,
      p_tool: name,
    });
    if (saved.error)
      throw new Error(
        saved.error.code === "40001"
          ? "Draft revision changed. Read it again before saving."
          : "The draft could not be saved.",
      );
    return output({ ...(saved.data as { revision: number }), lessonId, previewUrl: link });
  } catch (error) {
    return reply({
      isError: true,
      content: [
        {
          type: "text",
          text:
            error instanceof SyntaxError
              ? "Invalid JSON request."
              : error instanceof Error
                ? error.message
                : "Draft operation failed.",
        },
      ],
    });
  }
}
