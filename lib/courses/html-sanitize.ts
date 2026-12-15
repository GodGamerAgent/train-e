export type SafeHtmlNode =
  | { type: "text"; text: string }
  | {
      type: "element";
      tag: AllowedHtmlTag;
      attrs: Record<string, string>;
      children: SafeHtmlNode[];
    };

export const allowedHtmlTags = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "mark",
  "small",
  "sub",
  "sup",
  "code",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "a",
  "img",
  "figure",
  "figcaption",
  "details",
  "summary",
  "div",
  "span",
  "section",
  "aside",
  "kbd",
  "abbr",
] as const);

export type AllowedHtmlTag = typeof allowedHtmlTags extends Set<infer T> ? T : never;

const voidHtmlTags = new Set(["br", "hr", "img"]);

const dropSubtreeTags = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "template",
  "noscript",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "meta",
  "link",
  "base",
  "head",
  "title",
]);

const globalAllowedAttrs = new Set(["id", "title", "lang", "dir", "class", "data-callout"]);

const tagAllowedAttrs: Partial<Record<AllowedHtmlTag, Set<string>>> = {
  a: new Set(["href", "target", "rel"]),
  img: new Set(["src", "alt", "width", "height", "loading"]),
  th: new Set(["colspan", "rowspan", "scope"]),
  td: new Set(["colspan", "rowspan"]),
  ol: new Set(["start", "type"]),
  details: new Set(["open"]),
};

const safeClassToken = /^[a-zA-Z0-9_-]{1,40}$/;

function stripControlAndSpace(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 32 || code === 127) continue;
    out += input[i];
  }
  return out;
}

export function isSafeUrl(raw: string, kind: "link" | "image"): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  // Reject control characters or whitespace-obfuscated schemes
  const normalized = stripControlAndSpace(trimmed);
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  if (kind === "link" && trimmed.startsWith("#")) return true;
  if (!URL.canParse(normalized)) return false;
  const protocol = new URL(normalized).protocol.toLowerCase();
  if (kind === "image") return protocol === "https:" || protocol === "http:";
  return protocol === "https:" || protocol === "http:" || protocol === "mailto:";
}

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    const named: Record<string, string> = {
      amp: "&",
      lt: "<",
      gt: ">",
      quot: '"',
      apos: "'",
      nbsp: "\u00a0",
      mdash: "—",
      ndash: "–",
      copy: "©",
      rarr: "→",
      larr: "←",
    };
    const lower = entity.toLowerCase();
    if (Object.hasOwn(named, lower)) return named[lower];
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    } else if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    }
    return match;
  });
}

function parseAttributes(
  rawAttrs: string,
  tag: AllowedHtmlTag,
  strippedAttributes: Set<string>,
): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const allowedForTag = tagAllowedAttrs[tag];

  for (const match of rawAttrs.matchAll(attrPattern)) {
    const name = match[1].toLowerCase();
    const rawValue = match[2] ?? match[3] ?? match[4] ?? "";
    const value = decodeHtmlEntities(rawValue).trim();

    if (name.startsWith("on") || name === "style" || name === "srcdoc") {
      strippedAttributes.add(`${tag}[${name}]`);
      continue;
    }

    const isAllowed = globalAllowedAttrs.has(name) || Boolean(allowedForTag?.has(name));
    if (!isAllowed) {
      strippedAttributes.add(`${tag}[${name}]`);
      continue;
    }

    if (name === "href") {
      if (!isSafeUrl(value, "link")) {
        strippedAttributes.add(`${tag}[href]`);
        continue;
      }
      attrs.href = value;
      continue;
    }

    if (name === "src") {
      if (!isSafeUrl(value, "image")) {
        strippedAttributes.add(`${tag}[src]`);
        continue;
      }
      attrs.src = value;
      continue;
    }

    if (name === "target") {
      if (value === "_blank") {
        attrs.target = "_blank";
        attrs.rel = "noopener noreferrer";
      }
      continue;
    }

    if (name === "rel") {
      if (attrs.target === "_blank") {
        attrs.rel = "noopener noreferrer";
      } else if (/^[a-zA-Z0-9\s-]+$/.test(value)) {
        attrs.rel = value;
      }
      continue;
    }

    if (name === "class") {
      const safeTokens = value
        .split(/\s+/)
        .filter((token) => safeClassToken.test(token))
        .slice(0, 6);
      if (safeTokens.length > 0) attrs.class = safeTokens.join(" ");
      continue;
    }

    if (name === "colspan" || name === "rowspan" || name === "start" || name === "width" || name === "height") {
      if (/^\d{1,4}$/.test(value)) attrs[name] = value;
      continue;
    }

    if (name === "scope") {
      if (value === "col" || value === "row" || value === "colgroup" || value === "rowgroup") {
        attrs.scope = value;
      }
      continue;
    }

    if (name === "loading") {
      if (value === "lazy" || value === "eager") attrs.loading = value;
      continue;
    }

    if (name === "open") {
      attrs.open = "open";
      continue;
    }

    if (name === "id") {
      if (/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value)) attrs.id = value;
      continue;
    }

    if (name === "data-callout") {
      if (value === "info" || value === "tip" || value === "warning") attrs["data-callout"] = value;
      continue;
    }

    attrs[name] = value;
  }

  if (tag === "img" && !Object.hasOwn(attrs, "alt")) {
    attrs.alt = "";
  }

  return attrs;
}

export type SafeHtmlResult = {
  nodes: SafeHtmlNode[];
  strippedTags: string[];
  strippedAttributes: string[];
};

export function parseSafeHtml(source: string): SafeHtmlResult {
  const strippedTags = new Set<string>();
  const strippedAttributes = new Set<string>();
  const root: { tag: string | null; children: SafeHtmlNode[] } = { tag: null, children: [] };
  const stack: Array<{ tag: string | null; children: SafeHtmlNode[] }> = [root];

  let cursor = 0;
  let dropDepth = 0;
  let dropTag: string | null = null;

  const pushText = (raw: string) => {
    if (dropDepth > 0 || !raw) return;
    const text = decodeHtmlEntities(raw);
    if (!text) return;
    const current = stack[stack.length - 1];
    const last = current.children[current.children.length - 1];
    if (last?.type === "text") {
      last.text += text;
    } else {
      current.children.push({ type: "text", text });
    }
  };

  while (cursor < source.length) {
    const nextLt = source.indexOf("<", cursor);
    if (nextLt === -1) {
      pushText(source.slice(cursor));
      break;
    }
    if (nextLt > cursor) {
      pushText(source.slice(cursor, nextLt));
    }

    // HTML comment
    if (source.startsWith("<!--", nextLt)) {
      const commentEnd = source.indexOf("-->", nextLt + 4);
      cursor = commentEnd === -1 ? source.length : commentEnd + 3;
      continue;
    }

    // Find closing > respecting quoted attribute values
    let tagEnd = nextLt + 1;
    let quote: string | null = null;
    while (tagEnd < source.length) {
      const ch = source[tagEnd];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      tagEnd += 1;
    }

    if (tagEnd >= source.length) {
      pushText(source.slice(nextLt));
      break;
    }

    const token = source.slice(nextLt + 1, tagEnd).trim();
    cursor = tagEnd + 1;

    if (!token) continue;

    // Closing tag
    const closeMatch = /^\/\s*([a-zA-Z][a-zA-Z0-9:-]*)\s*$/.exec(token);
    if (closeMatch) {
      const closingName = closeMatch[1].toLowerCase();
      if (dropDepth > 0) {
        if (closingName === dropTag) {
          dropDepth -= 1;
          if (dropDepth === 0) dropTag = null;
        }
        continue;
      }
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tag === closingName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    // Opening tag
    const openMatch = /^([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*)$/.exec(token);
    if (!openMatch) {
      pushText(`<${token}>`);
      continue;
    }

    const tagName = openMatch[1].toLowerCase();
    let rest = openMatch[2];
    const selfClosing = /\/\s*$/.test(rest);
    if (selfClosing) rest = rest.replace(/\/\s*$/, "");

    if (dropDepth > 0) {
      if (tagName === dropTag && !selfClosing) dropDepth += 1;
      continue;
    }

    if (dropSubtreeTags.has(tagName)) {
      strippedTags.add(tagName);
      if (!selfClosing && !voidHtmlTags.has(tagName)) {
        dropDepth = 1;
        dropTag = tagName;
      }
      continue;
    }

    if (!allowedHtmlTags.has(tagName as AllowedHtmlTag)) {
      strippedTags.add(tagName);
      continue;
    }

    const safeTag = tagName as AllowedHtmlTag;
    const attrs = parseAttributes(rest, safeTag, strippedAttributes);
    const element: SafeHtmlNode = {
      type: "element",
      tag: safeTag,
      attrs,
      children: [],
    };
    stack[stack.length - 1].children.push(element);

    if (!selfClosing && !voidHtmlTags.has(safeTag)) {
      stack.push({ tag: safeTag, children: element.children });
    }
  }

  return {
    nodes: root.children,
    strippedTags: [...strippedTags],
    strippedAttributes: [...strippedAttributes],
  };
}

export const allowedHtmlSummary =
  "Headings (h1–h6), p, br, hr, strong, em, code, pre, blockquote, ul, ol, li, table, thead, tbody, tr, th, td, a (https/http/mailto/#), img (https/http/relative), figure, figcaption, details, summary, div, span, section, aside, mark, kbd, abbr.";
