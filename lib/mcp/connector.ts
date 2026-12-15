import "server-only";

import {
  type AssessmentContent,
  inspectLessonHtmlDiagnostics,
  type LessonBlock,
  parseAssessment,
  parseLessonBlocks,
} from "@/lib/courses/content";
import type { ActivityKind } from "@/lib/courses/outline";

export type McpConnectionStatus = {
  status: "connected" | "local-fixture" | "setup-required" | "error";
  label: string;
  detail: string;
  mode: "remote" | "local-fixture" | "none";
  endpoint?: string;
  tools: string[];
};

export type McpProposalRequest = {
  courseTitle: string;
  milestoneTitle: string;
  levelTitle: string;
  activityTitle: string;
  activityKind: ActivityKind;
  instruction: string;
  existingBlocks?: LessonBlock[];
  existingAssessment?: AssessmentContent;
};

export type McpProposalResult = {
  summary: string;
  sourceLabel: string;
  blocks?: LessonBlock[];
  assessment?: AssessmentContent;
  warnings: string[];
};

function allowedHosts(): Set<string> {
  const configured = process.env.TRAIN_E_MCP_ALLOWED_HOSTS?.trim();
  if (configured) {
    return new Set(
      configured
        .split(",")
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    );
  }
  return new Set(["127.0.0.1", "localhost", "::1"]);
}

function parseApprovedEndpoint(raw: string | undefined): { url?: URL; error?: string } {
  const trimmed = raw?.trim();
  if (!trimmed) return {};
  if (!URL.canParse(trimmed)) {
    return { error: "TRAIN_E_MCP_CONNECTOR_URL is not a valid URL." };
  }
  const url = new URL(trimmed);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { error: "MCP connector URL must use http or https." };
  }
  const hosts = allowedHosts();
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hosts.has(hostname)) {
    return {
      error: `Host "${hostname}" is not in TRAIN_E_MCP_ALLOWED_HOSTS. Add it to the approved allowlist before connecting.`,
    };
  }
  return { url };
}

function isLocalFixtureAllowed(): boolean {
  const mode = process.env.TRAIN_E_MCP_CONNECTOR_MODE?.trim().toLowerCase();
  if (mode === "disabled") return false;
  if (mode === "local-fixture") return true;
  if (mode === "remote") return false;
  return process.env.NODE_ENV !== "production";
}

function authHeaders(): Record<string, string> {
  const token = process.env.TRAIN_E_MCP_CONNECTOR_TOKEN?.trim();
  return {
    "content-type": "application/json",
    accept: "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function rpcCall<T>(url: URL, method: string, params: Record<string, unknown>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: crypto.randomUUID(),
        method,
        params,
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`MCP server responded with HTTP ${response.status}.`);
    }
    const payload = (await response.json()) as {
      result?: T;
      error?: { message?: string };
    };
    if (payload.error) {
      throw new Error(payload.error.message || "MCP server returned an error.");
    }
    if (payload.result === undefined) {
      throw new Error("MCP server returned an empty JSON-RPC result.");
    }
    return payload.result;
  } finally {
    clearTimeout(timer);
  }
}

export async function getMcpConnectorStatus(): Promise<McpConnectionStatus> {
  const rawUrl = process.env.TRAIN_E_MCP_CONNECTOR_URL;
  const parsed = parseApprovedEndpoint(rawUrl);

  if (parsed.error) {
    return {
      status: "error",
      label: "Blocked endpoint",
      detail: parsed.error,
      mode: "none",
      tools: [],
    };
  }

  if (parsed.url) {
    try {
      await rpcCall(parsed.url, "initialize", {
        protocolVersion: "2025-03-26",
        clientInfo: { name: "train-e-portal", version: "0.1.0" },
        capabilities: {},
      });
      const list = await rpcCall<{ tools?: Array<{ name?: string }> }>(
        parsed.url,
        "tools/list",
        {},
      );
      const tools = (list.tools ?? [])
        .map((tool) => tool.name)
        .filter((name): name is string => typeof name === "string");
      return {
        status: "connected",
        label: "Connected",
        detail: `Approved MCP server active at ${parsed.url.origin}${parsed.url.pathname}.`,
        mode: "remote",
        endpoint: parsed.url.toString(),
        tools,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Connection failed.";
      return {
        status: "error",
        label: "Disconnected",
        detail: `Could not reach ${parsed.url.origin}${parsed.url.pathname} (${reason}). Start the connector or verify TRAIN_E_MCP_CONNECTOR_URL.`,
        mode: "remote",
        endpoint: parsed.url.toString(),
        tools: [],
      };
    }
  }

  if (isLocalFixtureAllowed()) {
    return {
      status: "local-fixture",
      label: "Local dev connector",
      detail:
        "Using the built-in local development MCP connector. Set TRAIN_E_MCP_CONNECTOR_URL to connect an external approved MCP server.",
      mode: "local-fixture",
      tools: ["propose_lesson_draft", "propose_assessment_draft"],
    };
  }

  return {
    status: "setup-required",
    label: "Setup required",
    detail:
      "Configure TRAIN_E_MCP_CONNECTOR_URL and TRAIN_E_MCP_ALLOWED_HOSTS on the server to enable approved MCP authoring.",
    mode: "none",
    tools: [],
  };
}

function buildLocalFixtureProposal(request: McpProposalRequest): McpProposalResult {
  const topic = request.instruction.trim();
  const title = request.activityTitle.trim() || "Lesson";

  if (request.activityKind === "lesson") {
    const existing = request.existingBlocks ?? [];
    const proposed: LessonBlock[] = [
      ...existing,
      {
        id: crypto.randomUUID(),
        type: "heading",
        level: 2,
        text: topic.length <= 72 ? topic : `${title}: guided walkthrough`,
      },
      {
        id: crypto.randomUUID(),
        type: "text",
        text: `Drafted from MCP instruction: "${topic}". Review, edit, or reorder these blocks before saving your course draft.`,
      },
      {
        id: crypto.randomUUID(),
        type: "list",
        ordered: false,
        items: [
          `Connect ${title} to the goals of ${request.levelTitle}.`,
          "Walk through one concrete example before asking students to practice.",
          "Highlight edge cases with a short callout or table.",
        ],
      },
      {
        id: crypto.randomUUID(),
        type: "callout",
        tone: "tip",
        title: "Instructor review note",
        text: "Adjust the sample code and terminology to match what your cohort covered in class.",
      },
      {
        id: crypto.randomUUID(),
        type: "code",
        language: "javascript",
        code: `// Example starter for ${title}\nexport function describeTopic() {\n  return ${JSON.stringify(topic.slice(0, 80))};\n}`,
      },
    ];

    const diagnostics = inspectLessonHtmlDiagnostics(proposed);
    const warnings = [
      ...diagnostics.strippedTags.map((tag) => `Unsupported HTML tag <${tag}> was filtered.`),
      ...diagnostics.strippedAttributes.map(
        (attr) => `Unsupported HTML attribute ${attr} was filtered.`,
      ),
    ];

    return {
      summary: `Proposed ${proposed.length - existing.length} new lesson blocks for "${title}" using the local development MCP connector.`,
      sourceLabel: "Local dev MCP connector (development fixture)",
      blocks: proposed,
      warnings,
    };
  }

  const existingQuestions = request.existingAssessment?.questions ?? [];
  const opt1 = crypto.randomUUID();
  const opt2 = crypto.randomUUID();
  const opt3 = crypto.randomUUID();
  const assessment: AssessmentContent = {
    instructions:
      request.existingAssessment?.instructions ||
      `Complete these questions for ${title} (${request.levelTitle}).`,
    questions: [
      ...existingQuestions,
      {
        id: crypto.randomUUID(),
        type: "multiple_choice",
        prompt: `Which practice best applies "${topic.slice(0, 120)}" in ${request.levelTitle}?`,
        points: 2,
        options: [
          { id: opt1, text: "Verify behavior against clear acceptance criteria first" },
          { id: opt2, text: "Skip testing until after deployment" },
          { id: opt3, text: "Store secret keys inside client-side HTML" },
        ],
        correctOptionIds: [opt1],
        hint: "Think about what keeps student-facing behavior reliable and secure.",
        explanation:
          "Checking behavior against acceptance criteria early catches regressions before release.",
      },
    ],
  };

  return {
    summary: `Proposed 1 draft question for "${title}" using the local development MCP connector.`,
    sourceLabel: "Local dev MCP connector (development fixture)",
    assessment,
    warnings: [],
  };
}

function extractMcpToolPayload(result: unknown): Record<string, unknown> | null {
  if (!result || typeof result !== "object") return null;
  const record = result as Record<string, unknown>;
  if (record.structuredContent && typeof record.structuredContent === "object") {
    return record.structuredContent as Record<string, unknown>;
  }
  if (Array.isArray(record.content)) {
    for (const part of record.content) {
      if (part && typeof part === "object" && (part as Record<string, unknown>).type === "text") {
        const text = (part as Record<string, unknown>).text;
        if (typeof text === "string") {
          try {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
          } catch {
            // Try next part
          }
        }
      }
    }
  }
  return record;
}

export async function requestMcpProposal(
  request: McpProposalRequest,
): Promise<{ proposal?: McpProposalResult; error?: string }> {
  const status = await getMcpConnectorStatus();
  if (status.status === "setup-required" || status.status === "error") {
    return { error: status.detail };
  }

  if (status.mode === "local-fixture") {
    const proposal = buildLocalFixtureProposal(request);
    if (proposal.blocks) {
      const validated = parseLessonBlocks(proposal.blocks);
      if (!validated) return { error: "The proposed lesson blocks failed validation." };
      proposal.blocks = validated;
    }
    if (proposal.assessment) {
      const validated = parseAssessment(proposal.assessment);
      if (!validated) return { error: "The proposed assessment questions failed validation." };
      proposal.assessment = validated;
    }
    return { proposal };
  }

  const parsedEndpoint = parseApprovedEndpoint(process.env.TRAIN_E_MCP_CONNECTOR_URL);
  if (!parsedEndpoint.url) {
    return { error: parsedEndpoint.error || "MCP connector URL is not configured." };
  }

  try {
    const toolName =
      request.activityKind === "lesson" ? "propose_lesson_draft" : "propose_assessment_draft";
    const rawResult = await rpcCall(parsedEndpoint.url, "tools/call", {
      name: toolName,
      arguments: {
        courseTitle: request.courseTitle,
        milestoneTitle: request.milestoneTitle,
        levelTitle: request.levelTitle,
        activityTitle: request.activityTitle,
        activityKind: request.activityKind,
        instruction: request.instruction,
        existingBlocks: request.existingBlocks ?? [],
        existingAssessment: request.existingAssessment ?? null,
      },
    });

    const payload = extractMcpToolPayload(rawResult);
    if (!payload) {
      return { error: "The MCP connector returned an unreadable response." };
    }

    const summary =
      typeof payload.summary === "string" && payload.summary.trim()
        ? payload.summary.trim()
        : `Proposed updates from ${parsedEndpoint.url.origin}.`;

    if (request.activityKind === "lesson") {
      const validatedBlocks = parseLessonBlocks(payload.blocks);
      if (!validatedBlocks) {
        return {
          error:
            "The MCP connector returned lesson blocks that failed Train-e’s content validation.",
        };
      }
      const diagnostics = inspectLessonHtmlDiagnostics(validatedBlocks);
      const warnings = [
        ...diagnostics.strippedTags.map((tag) => `Unsupported HTML tag <${tag}> will be stripped.`),
        ...diagnostics.strippedAttributes.map(
          (attr) => `Unsupported HTML attribute ${attr} will be stripped.`,
        ),
      ];
      return {
        proposal: {
          summary,
          sourceLabel: `Approved MCP server (${parsedEndpoint.url.origin})`,
          blocks: validatedBlocks,
          warnings,
        },
      };
    }

    const validatedAssessment = parseAssessment(payload.assessment);
    if (!validatedAssessment) {
      return {
        error:
          "The MCP connector returned assessment data that failed Train-e’s content validation.",
      };
    }
    return {
      proposal: {
        summary,
        sourceLabel: `Approved MCP server (${parsedEndpoint.url.origin})`,
        assessment: validatedAssessment,
        warnings: [],
      },
    };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? `MCP connector request failed: ${error.message}`
          : "MCP connector request failed.",
    };
  }
}
