import { isSafeUrl, parseSafeHtml, type SafeHtmlNode } from "./html-sanitize";

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "em"; children: InlineNode[] }
  | { type: "strike"; children: InlineNode[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: InlineNode[] }
  | { type: "image"; src: string; alt: string }
  | { type: "html"; nodes: SafeHtmlNode[] };

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; children: InlineNode[] }
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "list"; ordered: boolean; items: InlineNode[][] }
  | { type: "blockquote"; children: MarkdownBlock[] }
  | { type: "callout"; tone: "info" | "tip" | "warning"; title: string; body: MarkdownBlock[] }
  | { type: "code"; language: string; code: string }
  | { type: "table"; headers: InlineNode[][]; rows: InlineNode[][][] }
  | { type: "divider" }
  | { type: "html"; nodes: SafeHtmlNode[] };

export type ParsedMarkdown = {
  blocks: MarkdownBlock[];
  strippedTags: string[];
  strippedAttributes: string[];
};

const htmlBlockStart =
  /^<(?:h[1-6]|p|hr|pre|blockquote|ul|ol|dl|table|figure|details|div|section|aside|script|style|iframe|object|embed|svg|form)\b/i;

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

export function parseInlineMarkdown(
  input: string,
  strippedTags: Set<string>,
  strippedAttributes: Set<string>,
): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  const pushText = (text: string) => {
    if (!text) return;
    const prev = nodes[nodes.length - 1];
    if (prev?.type === "text") prev.text += text;
    else nodes.push({ type: "text", text });
  };

  while (i < input.length) {
    // Escaped character
    if (input[i] === "\\" && i + 1 < input.length) {
      pushText(input[i + 1]);
      i += 2;
      continue;
    }

    // Inline code
    if (input[i] === "`") {
      const end = input.indexOf("`", i + 1);
      if (end !== -1) {
        nodes.push({ type: "code", text: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Image ![alt](src)
    if (input[i] === "!" && input[i + 1] === "[") {
      const closeBracket = input.indexOf("]", i + 2);
      if (closeBracket !== -1 && input[closeBracket + 1] === "(") {
        const closeParen = input.indexOf(")", closeBracket + 2);
        if (closeParen !== -1) {
          const alt = input.slice(i + 2, closeBracket);
          const src = input.slice(closeBracket + 2, closeParen).trim();
          if (isSafeUrl(src, "image")) {
            nodes.push({ type: "image", src, alt });
          } else {
            pushText(alt);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Link [label](href)
    if (input[i] === "[") {
      const closeBracket = input.indexOf("]", i + 1);
      if (closeBracket !== -1 && input[closeBracket + 1] === "(") {
        const closeParen = input.indexOf(")", closeBracket + 2);
        if (closeParen !== -1) {
          const label = input.slice(i + 1, closeBracket);
          const href = input.slice(closeBracket + 2, closeParen).trim();
          const children = parseInlineMarkdown(label, strippedTags, strippedAttributes);
          if (isSafeUrl(href, "link")) {
            nodes.push({ type: "link", href, children });
          } else {
            nodes.push(...children);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold **text** or __text__
    if (
      (input[i] === "*" && input[i + 1] === "*") ||
      (input[i] === "_" && input[i + 1] === "_")
    ) {
      const marker = input.slice(i, i + 2);
      const end = input.indexOf(marker, i + 2);
      if (end !== -1 && end > i + 2) {
        nodes.push({
          type: "strong",
          children: parseInlineMarkdown(input.slice(i + 2, end), strippedTags, strippedAttributes),
        });
        i = end + 2;
        continue;
      }
    }

    // Strikethrough ~~text~~
    if (input[i] === "~" && input[i + 1] === "~") {
      const end = input.indexOf("~~", i + 2);
      if (end !== -1 && end > i + 2) {
        nodes.push({
          type: "strike",
          children: parseInlineMarkdown(input.slice(i + 2, end), strippedTags, strippedAttributes),
        });
        i = end + 2;
        continue;
      }
    }

    // Italic *text* or _text_
    if (input[i] === "*" || input[i] === "_") {
      const marker = input[i];
      const end = input.indexOf(marker, i + 1);
      if (end !== -1 && end > i + 1 && input[i + 1] !== " ") {
        nodes.push({
          type: "em",
          children: parseInlineMarkdown(input.slice(i + 1, end), strippedTags, strippedAttributes),
        });
        i = end + 1;
        continue;
      }
    }

    // Inline HTML fragment
    if (input[i] === "<" && /^<\/?[a-zA-Z]/.test(input.slice(i))) {
      const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/.exec(input.slice(i));
      if (tagMatch) {
        const tag = tagMatch[1].toLowerCase();
        const closeTag = `</${tag}>`;
        const closeIdx = input.toLowerCase().indexOf(closeTag, i + tagMatch[0].length);
        const endIdx =
          closeIdx !== -1 ? closeIdx + closeTag.length : i + tagMatch[0].length;
        const fragment = input.slice(i, endIdx);
        const parsed = parseSafeHtml(fragment);
        for (const t of parsed.strippedTags) strippedTags.add(t);
        for (const a of parsed.strippedAttributes) strippedAttributes.add(a);
        if (parsed.nodes.length > 0) nodes.push({ type: "html", nodes: parsed.nodes });
        i = endIdx;
        continue;
      }
    }

    pushText(input[i]);
    i += 1;
  }

  return nodes;
}

export function parseMarkdown(source: string): ParsedMarkdown {
  const strippedTags = new Set<string>();
  const strippedAttributes = new Set<string>();
  const blocks = parseBlocks(source, strippedTags, strippedAttributes);
  return {
    blocks,
    strippedTags: [...strippedTags],
    strippedAttributes: [...strippedAttributes],
  };
}

function parseBlocks(
  source: string,
  strippedTags: Set<string>,
  strippedAttributes: Set<string>,
): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(trimmed);
    if (fence) {
      const language = fence[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ type: "divider" });
      i += 1;
      continue;
    }

    // ATX Heading
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({
        type: "heading",
        level,
        children: parseInlineMarkdown(heading[2], strippedTags, strippedAttributes),
      });
      i += 1;
      continue;
    }

    // Raw HTML block
    if (htmlBlockStart.test(trimmed)) {
      const htmlLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== "") {
        htmlLines.push(lines[i]);
        i += 1;
      }
      const parsed = parseSafeHtml(htmlLines.join("\n"));
      for (const t of parsed.strippedTags) strippedTags.add(t);
      for (const a of parsed.strippedAttributes) strippedAttributes.add(a);
      if (parsed.nodes.length > 0) blocks.push({ type: "html", nodes: parsed.nodes });
      continue;
    }

    // Blockquote or callout (> [!INFO] Title)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const calloutHeader = /^\[!(INFO|NOTE|TIP|WARNING)\]\s*(.*)$/i.exec(quoteLines[0] ?? "");
      if (calloutHeader) {
        const rawTone = calloutHeader[1].toUpperCase();
        const tone = rawTone === "TIP" ? "tip" : rawTone === "WARNING" ? "warning" : "info";
        const title =
          calloutHeader[2].trim() || (tone === "tip" ? "Tip" : tone === "warning" ? "Warning" : "Note");
        blocks.push({
          type: "callout",
          tone,
          title,
          body: parseBlocks(quoteLines.slice(1).join("\n"), strippedTags, strippedAttributes),
        });
      } else {
        blocks.push({
          type: "blockquote",
          children: parseBlocks(quoteLines.join("\n"), strippedTags, strippedAttributes),
        });
      }
      continue;
    }

    // GFM Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line).map((cell) =>
        parseInlineMarkdown(cell, strippedTags, strippedAttributes),
      );
      i += 2;
      const rows: InlineNode[][][] = [];
      while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
        const cells = splitTableRow(lines[i]);
        const normalized = headers.map((_, colIdx) =>
          parseInlineMarkdown(cells[colIdx] ?? "", strippedTags, strippedAttributes),
        );
        rows.push(normalized);
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Unordered or ordered list
    const unorderedMatch = /^[-*+]\s+(.*)$/.exec(trimmed);
    const orderedMatch = /^\d+\.\s+(.*)$/.exec(trimmed);
    if (unorderedMatch || orderedMatch) {
      const ordered = Boolean(orderedMatch);
      const items: InlineNode[][] = [];
      const matcher = ordered ? /^\d+\.\s+(.*)$/ : /^[-*+]\s+(.*)$/;
      while (i < lines.length) {
        const m = matcher.exec(lines[i].trim());
        if (!m) break;
        items.push(parseInlineMarkdown(m[1], strippedTags, strippedAttributes));
        i += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // Paragraph (collect consecutive plain lines)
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
        htmlBlockStart.test(cur)
      ) {
        break;
      }
      if (
        lines[i].includes("|") &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({
        type: "paragraph",
        children: parseInlineMarkdown(paraLines.join(" "), strippedTags, strippedAttributes),
      });
    }
  }

  return blocks;
}
