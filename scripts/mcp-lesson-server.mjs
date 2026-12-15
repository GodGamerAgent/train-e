import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

const host = process.env.TRAIN_E_MCP_SERVER_HOST || "127.0.0.1";
const port = Number(process.env.TRAIN_E_MCP_SERVER_PORT || 4100);
const expectedToken = process.env.TRAIN_E_MCP_CONNECTOR_TOKEN?.trim() || "";

const tools = [
  {
    name: "propose_lesson_draft",
    description:
      "Proposes validated ordered lesson blocks (visual, Markdown, and allowlisted HTML) for teacher review in Train-e.",
    inputSchema: {
      type: "object",
      properties: {
        courseTitle: { type: "string" },
        milestoneTitle: { type: "string" },
        levelTitle: { type: "string" },
        activityTitle: { type: "string" },
        instruction: { type: "string" },
        existingBlocks: { type: "array" },
      },
      required: ["instruction"],
    },
  },
  {
    name: "propose_assessment_draft",
    description:
      "Proposes interactive quiz or problem questions for teacher review in Train-e.",
    inputSchema: {
      type: "object",
      properties: {
        courseTitle: { type: "string" },
        levelTitle: { type: "string" },
        activityTitle: { type: "string" },
        instruction: { type: "string" },
        existingAssessment: { type: "object" },
      },
      required: ["instruction"],
    },
  },
];

function proposeLesson(args) {
  const instruction = String(args.instruction || "Draft a lesson section").trim();
  const title = String(args.activityTitle || "Lesson").trim();
  const existing = Array.isArray(args.existingBlocks) ? args.existingBlocks : [];
  const blocks = [
    ...existing,
    {
      id: randomUUID(),
      type: "heading",
      level: 2,
      text: instruction.length <= 72 ? instruction : `${title} overview`,
    },
    {
      id: randomUUID(),
      type: "text",
      text: `Proposed by the local MCP server for "${instruction}". Review and adjust any details before applying to your draft.`,
    },
    {
      id: randomUUID(),
      type: "callout",
      tone: "info",
      title: "Learning checklist",
      text: `Explain the core concept behind ${title}, inspect one worked example, and verify understanding with a quick check.`,
    },
    {
      id: randomUUID(),
      type: "code",
      language: "javascript",
      code: `// MCP starter snippet for ${title}\nconst objective = ${JSON.stringify(instruction.slice(0, 80))};\nconsole.log(objective);`,
    },
  ];
  return {
    summary: `Added ${blocks.length - existing.length} blocks for "${title}" from the local MCP server.`,
    blocks,
  };
}

function proposeAssessment(args) {
  const instruction = String(args.instruction || "Check key concepts").trim();
  const existing = args.existingAssessment?.questions ?? [];
  const optA = randomUUID();
  const optB = randomUUID();
  return {
    summary: `Added 1 draft question for "${instruction.slice(0, 60)}" from the local MCP server.`,
    assessment: {
      instructions:
        args.existingAssessment?.instructions || "Answer each question and check your work.",
      questions: [
        ...existing,
        {
          id: randomUUID(),
          type: "multiple_choice",
          prompt: `Which statement accurately describes ${instruction.slice(0, 120)}?`,
          points: 2,
          options: [
            { id: optA, text: "It enforces clear server-side validation and student feedback" },
            { id: optB, text: "It exposes raw draft data directly to students" },
          ],
          correctOptionIds: [optA],
          hint: "Focus on keeping student-facing views clean and validated.",
          explanation: "Validated content ensures predictable rendering and privacy.",
        },
      ],
    },
  };
}

const server = createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/mcp") {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  if (expectedToken && req.headers.authorization !== `Bearer ${expectedToken}`) {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Unauthorized" }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > 500_000) req.destroy();
  });

  req.on("end", () => {
    try {
      const rpc = JSON.parse(body);
      const id = rpc.id ?? null;

      if (rpc.method === "initialize") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2025-03-26",
              serverInfo: { name: "train-e-local-mcp", version: "0.1.0" },
              capabilities: { tools: {} },
            },
          }),
        );
        return;
      }

      if (rpc.method === "tools/list") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id, result: { tools } }));
        return;
      }

      if (rpc.method === "tools/call") {
        const name = rpc.params?.name;
        const args = rpc.params?.arguments ?? {};
        const structuredContent =
          name === "propose_lesson_draft"
            ? proposeLesson(args)
            : name === "propose_assessment_draft"
              ? proposeAssessment(args)
              : null;

        if (!structuredContent) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id,
              error: { code: -32601, message: `Unknown tool: ${String(name)}` },
            }),
          );
          return;
        }

        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: {
              structuredContent,
              content: [{ type: "text", text: JSON.stringify(structuredContent) }],
            },
          }),
        );
        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unsupported method: ${String(rpc.method)}` },
        }),
      );
    } catch {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Invalid JSON payload" },
        }),
      );
    }
  });
});

server.listen(port, host, () => {
  console.log(`Train-e local MCP server listening at http://${host}:${port}/mcp`);
});
