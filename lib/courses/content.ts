import { isSafeUrl, parseSafeHtml } from "./html-sanitize";
import { parseMarkdown } from "./markdown";

export type CalloutTone = "info" | "tip" | "warning";
export type InteractiveSource = { html: string; css: string; js: string };

export type LessonBlock =
  | { id: string; type: "heading"; level: 2 | 3; text: string }
  | { id: string; type: "text"; text: string }
  | { id: string; type: "list"; ordered: boolean; items: string[] }
  | { id: string; type: "image"; src: string; alt: string; caption?: string }
  | { id: string; type: "callout"; tone: CalloutTone; title: string; text: string }
  | { id: string; type: "table"; headers: string[]; rows: string[][] }
  | { id: string; type: "divider" }
  | { id: string; type: "code"; language: string; code: string }
  | { id: string; type: "markdown"; source: string }
  | { id: string; type: "html"; source: string }
  | { id: string; type: "interactive"; files: InteractiveSource };

export type LessonBlockType = LessonBlock["type"];

export const lessonBlockLabels: Record<LessonBlockType, string> = {
  heading: "Heading",
  text: "Text",
  list: "List",
  image: "Image",
  callout: "Callout",
  table: "Table",
  divider: "Divider",
  code: "Code example",
  markdown: "Markdown",
  html: "HTML",
  interactive: "Interactive lesson",
};

export type QuestionType =
  | "multiple_choice"
  | "multiple_select"
  | "short_answer"
  | "fill_in_the_blanks"
  | "matching"
  | "written_response";

export const questionTypeLabels: Record<QuestionType, string> = {
  multiple_choice: "Multiple choice",
  multiple_select: "Multiple select",
  short_answer: "Short answer",
  fill_in_the_blanks: "Fill in the blanks",
  matching: "Match the following",
  written_response: "Written response",
};

export type QuestionOption = {
  id: string;
  text: string;
  explanation?: string;
};

export type MatchPair = { id: string; rightId: string; left: string; right: string };

export type AssessmentQuestion = {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  options?: QuestionOption[];
  correctOptionIds?: string[];
  acceptedAnswers?: string[];
  blankAnswers?: string[][];
  matchPairs?: MatchPair[];
  rubric?: string;
  hint?: string;
  hintXpCost?: number;
  explanation?: string;
};

export type StudentAssessmentQuestion = {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  options?: QuestionOption[];
  blankCount?: number;
  matchPrompts?: QuestionOption[];
  matchChoices?: QuestionOption[];
  hasHint?: boolean;
  hintXpCost?: number;
};

export type AssessmentContent = {
  instructions?: string;
  questions: AssessmentQuestion[];
};

export type StudentAssessmentContent = {
  instructions?: string;
  questions: StudentAssessmentQuestion[];
};

export type SubmittedAnswers = Record<string, string | string[]>;

export type QuestionGradeResult = {
  questionId: string;
  status: "correct" | "incorrect" | "submitted" | "unanswered";
  earnedPoints: number;
  possiblePoints: number;
  explanation?: string;
  hintXpDeduction?: number;
  optionFeedback?: { optionId: string; correct: boolean; explanation?: string }[];
  partFeedback?: { correct: boolean; expected: string }[];
};

export type AssessmentGradeResult = {
  autoEarnedPoints: number;
  autoPossiblePoints: number;
  totalPossiblePoints: number;
  hasWrittenResponse: boolean;
  xpEligible?: boolean;
  xpEarned?: number;
  results: QuestionGradeResult[];
};

export type AssessmentAttempt = {
  id: string;
  submittedAt: string;
  grade: AssessmentGradeResult;
};

export const contentLimits = {
  blocks: 80,
  questions: 50,
  options: 12,
  listItems: 40,
  tableColumns: 10,
  tableRows: 40,
  acceptedAnswers: 20,
  questionParts: 12,
  textLength: 20_000,
  interactiveFile: 40_000,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
  );
}

function makeId(): string {
  return crypto.randomUUID();
}

function parseInteractiveSource(value: unknown): InteractiveSource | undefined {
  if (!isRecord(value)) return undefined;
  const { html, css, js } = value;
  if (
    typeof html !== "string" || html.length > contentLimits.interactiveFile ||
    typeof css !== "string" || css.length > contentLimits.interactiveFile ||
    typeof js !== "string" || js.length > contentLimits.interactiveFile
  ) return undefined;
  return { html, css, js };
}

export function createMatchPair(): MatchPair {
  return { id: makeId(), rightId: makeId(), left: "", right: "" };
}

export function createLessonBlock(type: LessonBlockType): LessonBlock {
  const id = makeId();
  switch (type) {
    case "heading":
      return { id, type: "heading", level: 2, text: "Section heading" };
    case "text":
      return { id, type: "text", text: "Write clear lesson text here." };
    case "list":
      return { id, type: "list", ordered: false, items: ["First point", "Second point"] };
    case "image":
      return {
        id,
        type: "image",
        src: "/full-stack-course.webp",
        alt: "Describe what the image shows for screen readers",
        caption: "",
      };
    case "callout":
      return {
        id,
        type: "callout",
        tone: "info",
        title: "Key concept",
        text: "Highlight an important idea or reminder here.",
      };
    case "table":
      return {
        id,
        type: "table",
        headers: ["Concept", "Example"],
        rows: [
          ["Semantic tag", "<main>"],
          ["Accessible label", "aria-label"],
        ],
      };
    case "divider":
      return { id, type: "divider" };
    case "code":
      return {
        id,
        type: "code",
        language: "javascript",
        code: 'console.log("Hello, Train-e");',
      };
    case "markdown":
      return {
        id,
        type: "markdown",
        source: "Write **Markdown** with `inline code` or [links](https://developer.mozilla.org).",
      };
    case "html":
      return {
        id,
        type: "html",
        source:
          '<aside data-callout="tip">\n  <strong>Tip:</strong> Mix allowlisted HTML directly with visual blocks.\n</aside>',
      };
    case "interactive":
      return { id, type, files: { html: "", css: "", js: "" } };
  }
}

export function createQuestion(type: QuestionType): AssessmentQuestion {
  const id = makeId();
  if (type === "multiple_choice") {
    const opt1 = makeId();
    const opt2 = makeId();
    return {
      id,
      type,
      prompt: "",
      points: 1,
      options: [
        { id: opt1, text: "Option A" },
        { id: opt2, text: "Option B" },
      ],
      correctOptionIds: [opt1],
      hint: "",
      explanation: "",
    };
  }
  if (type === "multiple_select") {
    const opt1 = makeId();
    const opt2 = makeId();
    const opt3 = makeId();
    return {
      id,
      type,
      prompt: "",
      points: 2,
      options: [
        { id: opt1, text: "Choice 1" },
        { id: opt2, text: "Choice 2" },
        { id: opt3, text: "Choice 3" },
      ],
      correctOptionIds: [opt1, opt2],
      hint: "",
      explanation: "",
    };
  }
  if (type === "short_answer") {
    return {
      id,
      type,
      prompt: "",
      points: 1,
      acceptedAnswers: [""],
      hint: "",
      explanation: "",
    };
  }
  if (type === "fill_in_the_blanks") {
    return { id, type, prompt: "", points: 1, blankAnswers: [[""]] };
  }
  if (type === "matching") {
    return { id, type, prompt: "", points: 1, matchPairs: [createMatchPair(), createMatchPair()] };
  }
  return {
    id,
    type: "written_response",
    prompt: "",
    points: 4,
    rubric: "",
    hint: "",
    explanation: "",
  };
}

export function parseLessonBlocks(value: unknown): LessonBlock[] | undefined {
  if (!Array.isArray(value) || value.length > contentLimits.blocks) return undefined;
  const seen = new Set<string>();
  const result: LessonBlock[] = [];

  for (const item of value) {
    if (!isRecord(item) || !isUuid(item.id) || seen.has(item.id) || typeof item.type !== "string") {
      return undefined;
    }
    seen.add(item.id);

    switch (item.type) {
      case "heading": {
        if (
          (item.level !== 2 && item.level !== 3) ||
          typeof item.text !== "string" ||
          item.text.length > 400
        ) {
          return undefined;
        }
        result.push({ id: item.id, type: "heading", level: item.level, text: item.text });
        break;
      }
      case "text": {
        if (typeof item.text !== "string" || item.text.length > contentLimits.textLength) {
          return undefined;
        }
        result.push({ id: item.id, type: "text", text: item.text });
        break;
      }
      case "list": {
        if (
          typeof item.ordered !== "boolean" ||
          !Array.isArray(item.items) ||
          item.items.length > contentLimits.listItems ||
          !item.items.every((entry) => typeof entry === "string" && entry.length <= 2000)
        ) {
          return undefined;
        }
        result.push({
          id: item.id,
          type: "list",
          ordered: item.ordered,
          items: item.items as string[],
        });
        break;
      }
      case "image": {
        if (
          typeof item.src !== "string" ||
          item.src.length > 2000 ||
          typeof item.alt !== "string" ||
          item.alt.length > 500 ||
          (item.caption !== undefined &&
            (typeof item.caption !== "string" || item.caption.length > 500))
        ) {
          return undefined;
        }
        const src = item.src.trim();
        if (src && !isSafeUrl(src, "image")) return undefined;
        result.push({
          id: item.id,
          type: "image",
          src,
          alt: item.alt,
          ...(item.caption ? { caption: item.caption } : {}),
        });
        break;
      }
      case "callout": {
        if (
          (item.tone !== "info" && item.tone !== "tip" && item.tone !== "warning") ||
          typeof item.title !== "string" ||
          item.title.length > 200 ||
          typeof item.text !== "string" ||
          item.text.length > contentLimits.textLength
        ) {
          return undefined;
        }
        result.push({
          id: item.id,
          type: "callout",
          tone: item.tone,
          title: item.title,
          text: item.text,
        });
        break;
      }
      case "table": {
        if (
          !Array.isArray(item.headers) ||
          item.headers.length === 0 ||
          item.headers.length > contentLimits.tableColumns ||
          !item.headers.every((h) => typeof h === "string" && h.length <= 400) ||
          !Array.isArray(item.rows) ||
          item.rows.length > contentLimits.tableRows
        ) {
          return undefined;
        }
        const headers = item.headers as string[];
        const rows: string[][] = [];
        for (const row of item.rows) {
          if (
            !Array.isArray(row) ||
            row.length > contentLimits.tableColumns ||
            !row.every((c) => typeof c === "string" && c.length <= 1000)
          ) {
            return undefined;
          }
          rows.push(headers.map((_, colIdx) => (row[colIdx] as string | undefined) ?? ""));
        }
        result.push({ id: item.id, type: "table", headers, rows });
        break;
      }
      case "divider": {
        result.push({ id: item.id, type: "divider" });
        break;
      }
      case "code": {
        if (
          typeof item.language !== "string" ||
          item.language.length > 40 ||
          typeof item.code !== "string" ||
          item.code.length > contentLimits.textLength
        ) {
          return undefined;
        }
        result.push({
          id: item.id,
          type: "code",
          language: item.language,
          code: item.code,
        });
        break;
      }
      case "markdown": {
        if (typeof item.source !== "string" || item.source.length > contentLimits.textLength) {
          return undefined;
        }
        result.push({ id: item.id, type: "markdown", source: item.source });
        break;
      }
      case "html": {
        if (typeof item.source !== "string" || item.source.length > contentLimits.textLength) {
          return undefined;
        }
        result.push({ id: item.id, type: "html", source: item.source });
        break;
      }
      case "interactive": {
        const files = parseInteractiveSource(item.files);
        if (!files) return undefined;
        result.push({ id: item.id, type: "interactive", files });
        break;
      }
      default:
        return undefined;
    }
  }

  return result;
}

export function parseAssessment(value: unknown): AssessmentContent | undefined {
  if (!isRecord(value)) return undefined;
  if (
    value.instructions !== undefined &&
    (typeof value.instructions !== "string" || value.instructions.length > contentLimits.textLength)
  ) {
    return undefined;
  }
  if (!Array.isArray(value.questions) || value.questions.length > contentLimits.questions) {
    return undefined;
  }

  const seenQ = new Set<string>();
  const questions: AssessmentQuestion[] = [];

  for (const raw of value.questions) {
    if (!isRecord(raw) || !isUuid(raw.id) || seenQ.has(raw.id)) return undefined;
    seenQ.add(raw.id);

    if (
      raw.type !== "multiple_choice" &&
      raw.type !== "multiple_select" &&
      raw.type !== "short_answer" &&
      raw.type !== "fill_in_the_blanks" &&
      raw.type !== "matching" &&
      raw.type !== "written_response"
    ) {
      return undefined;
    }
    if (typeof raw.prompt !== "string" || raw.prompt.length > 4000) return undefined;
    const points =
      typeof raw.points === "number" &&
      Number.isInteger(raw.points) &&
      raw.points >= 0 &&
      raw.points <= 1000
        ? raw.points
        : 1;
    if (raw.hint !== undefined && (typeof raw.hint !== "string" || raw.hint.length > 2000)) {
      return undefined;
    }
    if (
      raw.explanation !== undefined &&
      (typeof raw.explanation !== "string" || raw.explanation.length > 4000)
    ) {
      return undefined;
    }
    if (raw.rubric !== undefined && (typeof raw.rubric !== "string" || raw.rubric.length > 4000)) {
      return undefined;
    }

    const question: AssessmentQuestion = {
      id: raw.id,
      type: raw.type,
      prompt: raw.prompt,
      points,
      ...(raw.hint ? { hint: raw.hint } : {}),
      ...(typeof raw.hintXpCost === "number" &&
      Number.isInteger(raw.hintXpCost) &&
      raw.hintXpCost >= 0
        ? { hintXpCost: Math.min(points, raw.hintXpCost) }
        : {}),
      ...(raw.explanation ? { explanation: raw.explanation } : {}),
    };

    if (raw.type === "multiple_choice" || raw.type === "multiple_select") {
      if (!Array.isArray(raw.options) || raw.options.length > contentLimits.options) {
        return undefined;
      }
      const seenOpt = new Set<string>();
      const options: QuestionOption[] = [];
      for (const opt of raw.options) {
        if (
          !isRecord(opt) ||
          !isUuid(opt.id) ||
          seenOpt.has(opt.id) ||
          typeof opt.text !== "string" ||
          opt.text.length > 500
        ) {
          return undefined;
        }
        seenOpt.add(opt.id);
        if (
          opt.explanation !== undefined &&
          (typeof opt.explanation !== "string" || opt.explanation.length > 2000)
        )
          return undefined;
        options.push({
          id: opt.id,
          text: opt.text,
          ...(opt.explanation ? { explanation: opt.explanation } : {}),
        });
      }
      const rawCorrect = Array.isArray(raw.correctOptionIds) ? raw.correctOptionIds : [];
      const correctOptionIds = rawCorrect.filter(
        (id): id is string => typeof id === "string" && seenOpt.has(id),
      );
      question.options = options;
      question.correctOptionIds =
        raw.type === "multiple_choice"
          ? correctOptionIds.slice(0, 1)
          : [...new Set(correctOptionIds)];
    } else if (raw.type === "short_answer") {
      const rawAccepted = Array.isArray(raw.acceptedAnswers) ? raw.acceptedAnswers : [];
      if (
        rawAccepted.length > contentLimits.acceptedAnswers ||
        !rawAccepted.every((entry) => typeof entry === "string" && entry.length <= 400)
      ) {
        return undefined;
      }
      question.acceptedAnswers = rawAccepted as string[];
    } else if (raw.type === "fill_in_the_blanks") {
      const blanks = raw.blankAnswers;
      if (
        !Array.isArray(blanks) || blanks.length < 1 || blanks.length > contentLimits.questionParts ||
        !blanks.every((answers) => Array.isArray(answers) && answers.length >= 1 &&
          answers.length <= contentLimits.acceptedAnswers &&
          answers.every((answer) => typeof answer === "string" && answer.length <= 400))
      ) return undefined;
      question.blankAnswers = blanks;
    } else if (raw.type === "matching") {
      const pairs = raw.matchPairs;
      if (!Array.isArray(pairs) || pairs.length < 2 || pairs.length > contentLimits.questionParts) {
        return undefined;
      }
      const ids = new Set<string>();
      const matchPairs: MatchPair[] = [];
      for (const pair of pairs) {
        if (
          !isRecord(pair) || !isUuid(pair.id) || !isUuid(pair.rightId) || pair.id === pair.rightId ||
          ids.has(pair.id) || ids.has(pair.rightId) ||
          typeof pair.left !== "string" || pair.left.length > 400 ||
          typeof pair.right !== "string" || pair.right.length > 400
        ) return undefined;
        ids.add(pair.id);
        ids.add(pair.rightId);
        matchPairs.push({ id: pair.id, rightId: pair.rightId, left: pair.left, right: pair.right });
      }
      question.matchPairs = matchPairs;
    } else if (raw.rubric) {
      question.rubric = raw.rubric;
    }

    questions.push(question);
  }

  return {
    ...(value.instructions ? { instructions: value.instructions } : {}),
    questions,
  };
}

export function stripAnswerKeys(
  assessment?: AssessmentContent | StudentAssessmentContent,
): StudentAssessmentContent | undefined {
  if (!assessment) return undefined;
  return {
    ...(assessment.instructions ? { instructions: assessment.instructions } : {}),
    questions: assessment.questions.map((question) => ({
      id: question.id,
      type: question.type,
      prompt: question.prompt,
      points: question.points,
      ...(question.options
        ? { options: question.options.map((o) => ({ id: o.id, text: o.text })) }
        : {}),
      ...("blankAnswers" in question
        ? { blankCount: question.blankAnswers?.length }
        : "blankCount" in question ? { blankCount: question.blankCount } : {}),
      ...("matchPairs" in question && question.matchPairs
        ? {
            matchPrompts: question.matchPairs.map(({ id, left }) => ({ id, text: left })),
            matchChoices: question.matchPairs.map(({ rightId, right }) => ({ id: rightId, text: right }))
              .sort((a, b) => a.text.localeCompare(b.text) || a.id.localeCompare(b.id)),
          }
        : "matchChoices" in question
          ? { matchPrompts: question.matchPrompts, matchChoices: question.matchChoices }
          : {}),
      ...(("hint" in question && question.hint?.trim()) ||
      ("hasHint" in question && question.hasHint)
        ? { hasHint: true, hintXpCost: Math.min(question.points, question.hintXpCost ?? 1) }
        : {}),
    })),
  };
}

export function serializeLessonBlock(block: LessonBlock): string {
  switch (block.type) {
    case "heading":
      return `${"#".repeat(block.level)} ${block.text.trim() || "Section heading"}`;
    case "text":
      return block.text;
    case "list":
      return block.items
        .map((item, idx) => (block.ordered ? `${idx + 1}. ${item}` : `- ${item}`))
        .join("\n");
    case "image": {
      const img = `![${block.alt}](${block.src})`;
      return block.caption?.trim() ? `${img}\n*${block.caption.trim()}*` : img;
    }
    case "callout": {
      const tag = block.tone === "tip" ? "TIP" : block.tone === "warning" ? "WARNING" : "INFO";
      const bodyLines = block.text
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
      return `> [!${tag}] ${block.title}\n${bodyLines}`;
    }
    case "table": {
      const header = `| ${block.headers.join(" | ")} |`;
      const divider = `| ${block.headers.map(() => "---").join(" | ")} |`;
      const rows = block.rows.map((row) => `| ${row.join(" | ")} |`);
      return [header, divider, ...rows].join("\n");
    }
    case "divider":
      return "---";
    case "code":
      return `\`\`\`${block.language}\n${block.code}\n\`\`\``;
    case "markdown":
      return block.source;
    case "html":
      return block.source;
    case "interactive":
      return `\`\`\`train-e-lesson\n${JSON.stringify(block.files)}\n\`\`\``;
  }
}

export function serializeLessonSource(blocks: LessonBlock[]): string {
  return blocks.map(serializeLessonBlock).join("\n\n");
}

const topLevelHtmlPattern =
  /^<(?:h[1-6]|p|hr|pre|blockquote|ul|ol|dl|table|figure|details|div|section|aside|img|a|span|strong|em|mark|kbd|abbr|script|style|iframe|object|embed|svg|form)\b/i;

function hasMarkdownSyntax(text: string): boolean {
  return /[*_`[\]<>\\]/.test(text);
}

/**
 * Parses mixed Markdown and HTML raw source into ordered LessonBlocks while preserving
 * hand-written Markdown formatting and HTML source verbatim so switching back to Visual
 * tools never loses authored source.
 */
export function parseLessonSource(raw: string, existingBlocks: LessonBlock[] = []): LessonBlock[] {
  const normalized = raw.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const existingBySerialized = new Map<string, string[]>();
  for (const block of existingBlocks) {
    const key = serializeLessonBlock(block).trim();
    const list = existingBySerialized.get(key) ?? [];
    list.push(block.id);
    existingBySerialized.set(key, list);
  }

  const takeId = (chunk: string): string => {
    const list = existingBySerialized.get(chunk.trim());
    const reused = list?.shift();
    return reused ?? makeId();
  };

  const blocks: LessonBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    if (!lines[i].trim()) {
      i += 1;
      continue;
    }

    const trimmed = lines[i].trim();

    // Fenced code block
    const fence = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(trimmed);
    if (fence) {
      const start = i;
      const language = fence[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const rawChunk = lines.slice(start, i).join("\n");
      if (language === "train-e-lesson") {
        let files: InteractiveSource | undefined;
        try {
          files = parseInteractiveSource(JSON.parse(codeLines.join("\n")));
        } catch {
          // An unfinished block stays a plain code example until its JSON is valid.
        }
        if (files) {
          blocks.push({ id: takeId(rawChunk), type: "interactive", files });
          continue;
        }
      }
      blocks.push({ id: takeId(rawChunk), type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Raw HTML block — preserve verbatim!
    if (topLevelHtmlPattern.test(trimmed)) {
      const start = i;
      const htmlLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== "") {
        htmlLines.push(lines[i]);
        i += 1;
      }
      const source = htmlLines.join("\n");
      blocks.push({ id: takeId(source), type: "html", source });
      void start;
      continue;
    }

    // Divider
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ id: takeId(trimmed), type: "divider" });
      i += 1;
      continue;
    }

    // Heading (level 2 or 3 plain text -> visual heading; others -> verbatim markdown)
    const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      if ((level === 2 || level === 3) && !hasMarkdownSyntax(text)) {
        blocks.push({ id: takeId(trimmed), type: "heading", level, text });
      } else {
        blocks.push({ id: takeId(trimmed), type: "markdown", source: lines[i] });
      }
      i += 1;
      continue;
    }

    // Callout (> [!INFO|TIP|WARNING] Title)
    if (/^>\s*\[!(INFO|NOTE|TIP|WARNING)\]/i.test(trimmed)) {
      const start = i;
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const header = /^\[!(INFO|NOTE|TIP|WARNING)\]\s*(.*)$/i.exec(quoteLines[0] ?? "");
      const rawChunk = lines.slice(start, i).join("\n");
      if (header) {
        const toneKey = header[1].toUpperCase();
        const tone: CalloutTone =
          toneKey === "TIP" ? "tip" : toneKey === "WARNING" ? "warning" : "info";
        blocks.push({
          id: takeId(rawChunk),
          type: "callout",
          tone,
          title: header[2].trim() || "Note",
          text: quoteLines.slice(1).join("\n"),
        });
      } else {
        blocks.push({ id: takeId(rawChunk), type: "markdown", source: rawChunk });
      }
      continue;
    }

    // Generic blockquote -> preserve as verbatim Markdown
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i]);
        i += 1;
      }
      const source = quoteLines.join("\n");
      blocks.push({ id: takeId(source), type: "markdown", source });
      continue;
    }

    // Table
    if (
      lines[i].includes("|") &&
      i + 1 < lines.length &&
      lines[i + 1]
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .every((cell) => /^:?-{3,}:?$/.test(cell.trim()))
    ) {
      const start = i;
      const splitCells = (rowLine: string) =>
        rowLine
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());
      const headers = splitCells(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
        const cells = splitCells(lines[i]);
        rows.push(headers.map((_, col) => cells[col] ?? ""));
        i += 1;
      }
      const rawChunk = lines.slice(start, i).join("\n");
      const allPlain =
        headers.every((h) => !hasMarkdownSyntax(h)) &&
        rows.every((r) => r.every((c) => !hasMarkdownSyntax(c)));
      if (allPlain) {
        blocks.push({ id: takeId(rawChunk), type: "table", headers, rows });
      } else {
        blocks.push({ id: takeId(rawChunk), type: "markdown", source: rawChunk });
      }
      continue;
    }

    // Standalone image ![alt](src) with optional italic caption
    const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(trimmed);
    if (imgMatch && isSafeUrl(imgMatch[2].trim(), "image")) {
      const start = i;
      let caption = "";
      if (i + 1 < lines.length) {
        const capMatch = /^\*([^*]+)\*\s*$/.exec(lines[i + 1].trim());
        if (capMatch) {
          caption = capMatch[1].trim();
          i += 1;
        }
      }
      i += 1;
      const rawChunk = lines.slice(start, i).join("\n");
      blocks.push({
        id: takeId(rawChunk),
        type: "image",
        alt: imgMatch[1],
        src: imgMatch[2].trim(),
        ...(caption ? { caption } : {}),
      });
      continue;
    }

    // List
    const unorderedMatch = /^[-*+]\s+(.*)$/.exec(trimmed);
    const orderedMatch = /^\d+\.\s+(.*)$/.exec(trimmed);
    if (unorderedMatch || orderedMatch) {
      const ordered = Boolean(orderedMatch);
      const matcher = ordered ? /^\d+\.\s+(.*)$/ : /^[-*+]\s+(.*)$/;
      const start = i;
      const items: string[] = [];
      while (i < lines.length) {
        const m = matcher.exec(lines[i].trim());
        if (!m) break;
        items.push(m[1]);
        i += 1;
      }
      const rawChunk = lines.slice(start, i).join("\n");
      if (items.every((entry) => !hasMarkdownSyntax(entry))) {
        blocks.push({ id: takeId(rawChunk), type: "list", ordered, items });
      } else {
        blocks.push({ id: takeId(rawChunk), type: "markdown", source: rawChunk });
      }
      continue;
    }

    // Paragraph (collect until blank line or block starter)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        /^```/.test(cur) ||
        /^(#{1,6})\s+/.test(cur) ||
        /^(?:---+|\*\*\*+|___+)$/.test(cur) ||
        /^>\s?/.test(cur) ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        topLevelHtmlPattern.test(cur)
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i += 1;
    }
    const source = paraLines.join("\n");
    if (!hasMarkdownSyntax(source)) {
      blocks.push({ id: takeId(source), type: "text", text: source });
    } else {
      blocks.push({ id: takeId(source), type: "markdown", source });
    }
  }

  return blocks;
}

export function inspectLessonHtmlDiagnostics(blocks: LessonBlock[]): {
  strippedTags: string[];
  strippedAttributes: string[];
} {
  const tags = new Set<string>();
  const attrs = new Set<string>();

  for (const block of blocks) {
    if (block.type === "html") {
      const parsed = parseSafeHtml(block.source);
      for (const t of parsed.strippedTags) tags.add(t);
      for (const a of parsed.strippedAttributes) attrs.add(a);
    } else if (block.type === "markdown") {
      const parsed = parseMarkdown(block.source);
      for (const t of parsed.strippedTags) tags.add(t);
      for (const a of parsed.strippedAttributes) attrs.add(a);
    }
  }

  return { strippedTags: [...tags], strippedAttributes: [...attrs] };
}

export function gradeAssessmentLocally(
  assessment: AssessmentContent,
  answers: SubmittedAnswers,
): AssessmentGradeResult {
  let autoEarnedPoints = 0;
  let autoPossiblePoints = 0;
  let totalPossiblePoints = 0;
  let hasWrittenResponse = false;
  const results: QuestionGradeResult[] = [];

  for (const question of assessment.questions) {
    const possible = Math.max(0, question.points);
    totalPossiblePoints += possible;
    const submitted = answers[question.id];
    let status: QuestionGradeResult["status"] = "unanswered";
    let earnedPoints = 0;
    let partFeedback: QuestionGradeResult["partFeedback"];

    if (question.type === "multiple_choice") {
      autoPossiblePoints += possible;
      const choice = typeof submitted === "string" ? submitted : "";
      if (!choice) {
        status = "unanswered";
      } else if (choice === question.correctOptionIds?.[0]) {
        status = "correct";
        earnedPoints = possible;
      } else {
        status = "incorrect";
      }
      autoEarnedPoints += earnedPoints;
    } else if (question.type === "multiple_select") {
      autoPossiblePoints += possible;
      const chosen = Array.isArray(submitted) ? [...new Set(submitted)].sort() : [];
      const expected = [...new Set(question.correctOptionIds ?? [])].sort();
      if (chosen.length === 0) {
        status = "unanswered";
      } else if (
        expected.length > 0 &&
        chosen.length === expected.length &&
        chosen.every((value, idx) => value === expected[idx])
      ) {
        status = "correct";
        earnedPoints = possible;
      } else {
        status = "incorrect";
      }
      autoEarnedPoints += earnedPoints;
    } else if (question.type === "short_answer") {
      autoPossiblePoints += possible;
      const text = typeof submitted === "string" ? submitted.trim().toLowerCase() : "";
      const accepted = (question.acceptedAnswers ?? [])
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);
      if (!text) {
        status = "unanswered";
      } else if (accepted.includes(text)) {
        status = "correct";
        earnedPoints = possible;
      } else {
        status = "incorrect";
      }
      autoEarnedPoints += earnedPoints;
    } else if (question.type === "fill_in_the_blanks" || question.type === "matching") {
      autoPossiblePoints += possible;
      const parts = question.type === "matching" ? question.matchPairs : question.blankAnswers;
      if (parts?.length && Array.isArray(submitted) && submitted.length === parts.length &&
        submitted.every((value) => value.trim())) {
        partFeedback = parts.map((part, index) => {
          if (!Array.isArray(part)) {
            return { correct: submitted[index] === part.rightId, expected: part.right };
          }
          const answer = submitted[index].trim().toLowerCase();
          const accepted = part.map((value) => value.trim()).filter(Boolean);
          return {
            correct: accepted.some((value) => value.toLowerCase() === answer),
            expected: accepted[0] ?? "",
          };
        });
        status = partFeedback.every(({ correct }) => correct) ? "correct" : "incorrect";
        if (status === "correct") earnedPoints = possible;
      }
      autoEarnedPoints += earnedPoints;
    } else {
      hasWrittenResponse = true;
      const text = typeof submitted === "string" ? submitted.trim() : "";
      status = text ? "submitted" : "unanswered";
    }

    results.push({
      questionId: question.id,
      status,
      earnedPoints,
      possiblePoints: possible,
      ...(partFeedback ? { partFeedback } : {}),
      ...(question.options
        ? {
            optionFeedback: question.options.map((option) => ({
              optionId: option.id,
              correct: question.correctOptionIds?.includes(option.id) ?? false,
              ...(option.explanation ? { explanation: option.explanation } : {}),
            })),
          }
        : {}),
      ...(status !== "unanswered" && question.explanation?.trim()
        ? { explanation: question.explanation }
        : {}),
    });
  }

  return {
    autoEarnedPoints,
    autoPossiblePoints,
    totalPossiblePoints,
    hasWrittenResponse,
    results,
  };
}
