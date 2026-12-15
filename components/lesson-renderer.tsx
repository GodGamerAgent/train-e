"use client";

import { createElement, Fragment, type ReactNode } from "react";
import type { LessonBlock } from "@/lib/courses/content";
import { parseSafeHtml, type SafeHtmlNode } from "@/lib/courses/html-sanitize";
import { type InlineNode, type MarkdownBlock, parseMarkdown } from "@/lib/courses/markdown";
import { InteractiveLesson, type LessonFrameActions } from "./interactive-lesson";

function mapHtmlProps(
  tag: string,
  attrs: Record<string, string>,
  key: string,
): Record<string, unknown> {
  const props: Record<string, unknown> = { key };
  for (const [name, value] of Object.entries(attrs)) {
    if (name === "class") {
      props.className = value;
    } else if (name === "colspan") {
      props.colSpan = Number(value);
    } else if (name === "rowspan") {
      props.rowSpan = Number(value);
    } else if (name === "open") {
      props.open = true;
    } else if (name === "start") {
      props.start = Number(value);
    } else {
      props[name] = value;
    }
  }
  if (tag === "a" && props.target === "_blank") {
    props.rel = "noopener noreferrer";
  }
  return props;
}

function renderSafeHtmlNodes(nodes: SafeHtmlNode[], keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let seq = 0;
  for (const node of nodes) {
    seq += 1;
    const key = `${keyPrefix}-h${seq}`;
    if (node.type === "text") {
      out.push(<Fragment key={key}>{node.text}</Fragment>);
      continue;
    }
    const children =
      node.children.length > 0 ? renderSafeHtmlNodes(node.children, key) : undefined;
    const props = mapHtmlProps(node.tag, node.attrs, key);
    const element = createElement(node.tag, props, children);

    if (node.tag === "table" || node.tag === "pre") {
      out.push(
        <div key={key} className="scroll-region lesson-scroll">
          {element}
        </div>,
      );
      continue;
    }
    out.push(element);
  }
  return out;
}

function renderInlineNodes(nodes: InlineNode[], keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let seq = 0;
  for (const node of nodes) {
    seq += 1;
    const key = `${keyPrefix}-i${seq}`;
    switch (node.type) {
      case "text":
        out.push(<Fragment key={key}>{node.text}</Fragment>);
        break;
      case "strong":
        out.push(<strong key={key}>{renderInlineNodes(node.children, key)}</strong>);
        break;
      case "em":
        out.push(<em key={key}>{renderInlineNodes(node.children, key)}</em>);
        break;
      case "strike":
        out.push(<s key={key}>{renderInlineNodes(node.children, key)}</s>);
        break;
      case "code":
        out.push(
          <code key={key} className="lesson-inline-code">
            {node.text}
          </code>,
        );
        break;
      case "link": {
        const external = /^https?:\/\//i.test(node.href);
        out.push(
          <a
            key={key}
            href={node.href}
            className="text-link"
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}
          >
            {renderInlineNodes(node.children, key)}
          </a>,
        );
        break;
      }
      case "image":
        out.push(
          // biome-ignore lint/performance/noImgElement: Teacher-authored external/relative URLs render directly with allowlist checks.
          <img key={key} src={node.src} alt={node.alt} className="lesson-image" loading="lazy" />,
        );
        break;
      case "html":
        out.push(<Fragment key={key}>{renderSafeHtmlNodes(node.nodes, key)}</Fragment>);
        break;
    }
  }
  return out;
}

function renderMarkdownBlocks(blocks: MarkdownBlock[], keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let seq = 0;
  for (const block of blocks) {
    seq += 1;
    const key = `${keyPrefix}-b${seq}`;
    switch (block.type) {
      case "heading": {
        const tag = `h${Math.min(6, Math.max(2, block.level))}` as "h2" | "h3" | "h4" | "h5" | "h6";
        out.push(
          createElement(tag, { key, className: "lesson-h" }, renderInlineNodes(block.children, key)),
        );
        break;
      }
      case "paragraph":
        out.push(
          <p key={key} className="lesson-p">
            {renderInlineNodes(block.children, key)}
          </p>,
        );
        break;
      case "list": {
        const ListTag = block.ordered ? "ol" : "ul";
        const items: ReactNode[] = [];
        let itemSeq = 0;
        for (const item of block.items) {
          itemSeq += 1;
          const itemKey = `${key}-li-${itemSeq}`;
          items.push(<li key={itemKey}>{renderInlineNodes(item, itemKey)}</li>);
        }
        out.push(
          <ListTag key={key} className="lesson-list">
            {items}
          </ListTag>,
        );
        break;
      }
      case "blockquote":
        out.push(
          <blockquote key={key} className="lesson-quote">
            {renderMarkdownBlocks(block.children, key)}
          </blockquote>,
        );
        break;
      case "callout":
        out.push(
          <aside key={key} className={`lesson-callout lesson-callout-${block.tone}`}>
            <p className="lesson-callout-title">{block.title}</p>
            <div className="lesson-callout-body">{renderMarkdownBlocks(block.body, key)}</div>
          </aside>,
        );
        break;
      case "code":
        out.push(
          <div key={key} className="lesson-code-block">
            {block.language && <div className="lesson-code-lang">{block.language}</div>}
            <div className="scroll-region">
              <pre>
                <code>{block.code}</code>
              </pre>
            </div>
          </div>,
        );
        break;
      case "table": {
        const headerCells: ReactNode[] = [];
        let hSeq = 0;
        for (const header of block.headers) {
          hSeq += 1;
          const hKey = `${key}-th-${hSeq}`;
          headerCells.push(
            <th key={hKey} scope="col">
              {renderInlineNodes(header, hKey)}
            </th>,
          );
        }
        const bodyRows: ReactNode[] = [];
        let rSeq = 0;
        for (const row of block.rows) {
          rSeq += 1;
          const rKey = `${key}-tr-${rSeq}`;
          const cells: ReactNode[] = [];
          let cSeq = 0;
          for (const cell of row) {
            cSeq += 1;
            const cKey = `${rKey}-td-${cSeq}`;
            cells.push(<td key={cKey}>{renderInlineNodes(cell, cKey)}</td>);
          }
          bodyRows.push(<tr key={rKey}>{cells}</tr>);
        }
        out.push(
          <div key={key} className="scroll-region lesson-scroll">
            <table>
              <thead>
                <tr>{headerCells}</tr>
              </thead>
              <tbody>{bodyRows}</tbody>
            </table>
          </div>,
        );
        break;
      }
      case "divider":
        out.push(<hr key={key} className="lesson-divider" />);
        break;
      case "html":
        out.push(
          <div key={key} className="lesson-html-fragment">
            {renderSafeHtmlNodes(block.nodes, key)}
          </div>,
        );
        break;
    }
  }
  return out;
}

export function MarkdownContent({ source }: { source: string }) {
  const parsed = parseMarkdown(source);
  return <div className="lesson-prose">{renderMarkdownBlocks(parsed.blocks, "md")}</div>;
}

export function LessonBlockView({ block, actions }: { block: LessonBlock; actions?: LessonFrameActions }) {
  switch (block.type) {
    case "heading":
      return block.level === 2 ? (
        <h2 className="lesson-h">{block.text.trim() || "Untitled heading"}</h2>
      ) : (
        <h3 className="lesson-h">{block.text.trim() || "Untitled heading"}</h3>
      );
    case "text": {
      const paragraphs: ReactNode[] = [];
      let pSeq = 0;
      for (const para of block.text.split(/\n{2,}/)) {
        pSeq += 1;
        paragraphs.push(
          <p key={`${block.id}-p-${pSeq}`} className="lesson-p">
            {para}
          </p>,
        );
      }
      return <div className="lesson-text-block">{paragraphs}</div>;
    }
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      const items: ReactNode[] = [];
      let liSeq = 0;
      for (const item of block.items) {
        liSeq += 1;
        items.push(<li key={`${block.id}-item-${liSeq}`}>{item}</li>);
      }
      return <Tag className="lesson-list">{items}</Tag>;
    }
    case "image":
      return block.src ? (
        <figure className="lesson-figure">
          {/* biome-ignore lint/performance/noImgElement: Validated allowlist image URL renders directly in lesson canvas. */}
          <img src={block.src} alt={block.alt} className="lesson-image" loading="lazy" />
          {block.caption?.trim() && <figcaption>{block.caption}</figcaption>}
        </figure>
      ) : (
        <p className="lesson-empty-note">Add an image URL and alt text to display this image.</p>
      );
    case "callout":
      return (
        <aside className={`lesson-callout lesson-callout-${block.tone}`}>
          <p className="lesson-callout-title">{block.title.trim() || "Note"}</p>
          <p className="lesson-callout-body">{block.text}</p>
        </aside>
      );
    case "table": {
      const headerCells: ReactNode[] = [];
      let hSeq = 0;
      for (const header of block.headers) {
        hSeq += 1;
        headerCells.push(
          <th key={`${block.id}-h-${hSeq}`} scope="col">
            {header}
          </th>,
        );
      }
      const rows: ReactNode[] = [];
      let rSeq = 0;
      for (const row of block.rows) {
        rSeq += 1;
        const cells: ReactNode[] = [];
        let cSeq = 0;
        for (const cell of row) {
          cSeq += 1;
          cells.push(<td key={`${block.id}-c-${rSeq}-${cSeq}`}>{cell}</td>);
        }
        rows.push(<tr key={`${block.id}-r-${rSeq}`}>{cells}</tr>);
      }
      return (
        <div className="scroll-region lesson-scroll">
          <table>
            <thead>
              <tr>{headerCells}</tr>
            </thead>
            <tbody>{rows}</tbody>
          </table>
        </div>
      );
    }
    case "divider":
      return <hr className="lesson-divider" />;
    case "code":
      return (
        <div className="lesson-code-block">
          {block.language.trim() && <div className="lesson-code-lang">{block.language}</div>}
          <div className="scroll-region">
            <pre>
              <code>{block.code}</code>
            </pre>
          </div>
        </div>
      );
    case "markdown": {
      const parsed = parseMarkdown(block.source);
      return <div className="lesson-prose">{renderMarkdownBlocks(parsed.blocks, block.id)}</div>;
    }
    case "html": {
      const parsed = parseSafeHtml(block.source);
      return (
        <div className="lesson-html-fragment">
          {renderSafeHtmlNodes(parsed.nodes, block.id)}
        </div>
      );
    }
    case "interactive":
      return <InteractiveLesson files={block.files} actions={actions} />;
  }
}

export function LessonRenderer({ blocks, actions }: { blocks: LessonBlock[]; actions?: LessonFrameActions }) {
  if (blocks.length === 0) {
    return (
      <p className="lesson-empty-note">
        This lesson doesn’t have any content blocks yet.
      </p>
    );
  }
  return (
    <div className="lesson-prose">
      {blocks.map((block) => (
        <div key={block.id} className="lesson-rendered-block">
          <LessonBlockView block={block} actions={actions} />
        </div>
      ))}
    </div>
  );
}
