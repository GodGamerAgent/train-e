"use client";

import { useId, useMemo, useRef, useState } from "react";
import {
  type CalloutTone,
  contentLimits,
  createLessonBlock,
  inspectLessonHtmlDiagnostics,
  type LessonBlock,
  type LessonBlockType,
  lessonBlockLabels,
  parseLessonSource,
  serializeLessonSource,
} from "@/lib/courses/content";
import { allowedHtmlSummary } from "@/lib/courses/html-sanitize";
import { type Activity, activityKinds, isActivityKind, limits } from "@/lib/courses/outline";
import type { McpConnectionStatus } from "@/lib/mcp/connector";
import { InteractiveLessonEditor } from "./interactive-lesson";
import { LessonBlockView, LessonRenderer, MarkdownContent } from "./lesson-renderer";
import { McpConnectorPanel, McpStatusBadge } from "./mcp-connector-panel";
import { Button } from "./ui";

const visualBlockPalette: LessonBlockType[] = [
  "heading",
  "text",
  "list",
  "image",
  "callout",
  "table",
  "divider",
  "code",
];

const sourceBlockPalette: LessonBlockType[] = ["markdown", "html", "interactive"];

function shift<T>(items: T[], index: number, direction: number): T[] {
  const next = [...items];
  const target = index + direction;
  if (target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function reorderById<T extends { id: string }>(
  items: T[],
  sourceId: string,
  targetId: string,
): T[] {
  const from = items.findIndex((item) => item.id === sourceId);
  const to = items.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0 || from === to) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

function duplicateBlock(block: LessonBlock): LessonBlock {
  return { ...structuredClone(block), id: crypto.randomUUID() };
}

function wrapSelection(
  textarea: HTMLTextAreaElement | null,
  currentValue: string,
  before: string,
  after: string,
  fallbackText: string,
  commit: (nextValue: string) => void,
) {
  if (!textarea) {
    commit(`${currentValue}${before}${fallbackText}${after}`);
    return;
  }
  const start = textarea.selectionStart ?? currentValue.length;
  const end = textarea.selectionEnd ?? currentValue.length;
  const selected = currentValue.slice(start, end) || fallbackText;
  const next = `${currentValue.slice(0, start)}${before}${selected}${after}${currentValue.slice(end)}`;
  commit(next);
  requestAnimationFrame(() => {
    textarea.focus();
    textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
  });
}

function WysiwygBlockSurface({
  block,
  index,
  isFocused,
  onFocusBlock,
  onChange,
}: {
  block: LessonBlock;
  index: number;
  isFocused: boolean;
  onFocusBlock: () => void;
  onChange: (next: LessonBlock) => void;
}) {
  const idPrefix = useId();
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const [editingSource, setEditingSource] = useState(false);

  switch (block.type) {
    case "heading":
      return (
        <div className="wysiwyg-heading-block">
          <input
            type="text"
            className={`wysiwyg-inline-input wysiwyg-h${block.level}`}
            aria-label={`Heading ${index + 1} text`}
            value={block.text}
            maxLength={400}
            placeholder="Type a section heading…"
            onFocus={onFocusBlock}
            onChange={(event) => onChange({ ...block, text: event.target.value })}
          />
          {isFocused && (
            <div className="wysiwyg-inline-pills">
              <button
                type="button"
                className="wysiwyg-pill-btn"
                aria-pressed={block.level === 2}
                onClick={() => onChange({ ...block, level: 2 })}
              >
                H2
              </button>
              <button
                type="button"
                className="wysiwyg-pill-btn"
                aria-pressed={block.level === 3}
                onClick={() => onChange({ ...block, level: 3 })}
              >
                H3
              </button>
            </div>
          )}
        </div>
      );

    case "text": {
      const applyFormat = (before: string, after: string, placeholder: string) =>
        wrapSelection(textRef.current, block.text, before, after, placeholder, (text) =>
          onChange({ ...block, text }),
        );

      return (
        <div className="wysiwyg-richtext-block">
          {isFocused && (
            <div className="wysiwyg-format-bar" role="toolbar" aria-label="Rich-text formatting">
              <button
                type="button"
                className="wysiwyg-fmt-btn"
                title="Bold (Cmd/Ctrl+B)"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => applyFormat("**", "**", "bold text")}
              >
                <strong>B</strong>
              </button>
              <button
                type="button"
                className="wysiwyg-fmt-btn"
                title="Italic (Cmd/Ctrl+I)"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => applyFormat("*", "*", "italic text")}
              >
                <em>I</em>
              </button>
              <button
                type="button"
                className="wysiwyg-fmt-btn"
                title="Inline code (Cmd/Ctrl+E)"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => applyFormat("`", "`", "code")}
              >
                {"</>"}
              </button>
              <button
                type="button"
                className="wysiwyg-fmt-btn"
                title="Insert link"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => applyFormat("[", "](https://developer.mozilla.org)", "link text")}
              >
                Link
              </button>
            </div>
          )}
          <textarea
            ref={textRef}
            className="wysiwyg-inline-textarea"
            aria-label={`Paragraph ${index + 1}`}
            rows={Math.max(2, block.text.split("\n").length)}
            value={block.text}
            placeholder="Write lesson content directly here… Supports **bold**, *italic*, `code`, and links."
            onFocus={onFocusBlock}
            onKeyDown={(event) => {
              if (!(event.metaKey || event.ctrlKey)) return;
              const key = event.key.toLowerCase();
              if (key === "b") {
                event.preventDefault();
                applyFormat("**", "**", "bold text");
              } else if (key === "i") {
                event.preventDefault();
                applyFormat("*", "*", "italic text");
              } else if (key === "e") {
                event.preventDefault();
                applyFormat("`", "`", "code");
              }
            }}
            onChange={(event) => onChange({ ...block, text: event.target.value })}
          />
          {!isFocused && /[*_`[\]]/.test(block.text) && (
            <div className="wysiwyg-live-hint">
              <MarkdownContent source={block.text} />
            </div>
          )}
        </div>
      );
    }

    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <div className="wysiwyg-list-block">
          {isFocused && (
            <div className="wysiwyg-inline-pills">
              <button
                type="button"
                className="wysiwyg-pill-btn"
                aria-pressed={!block.ordered}
                onClick={() => onChange({ ...block, ordered: false })}
              >
                Bulleted
              </button>
              <button
                type="button"
                className="wysiwyg-pill-btn"
                aria-pressed={block.ordered}
                onClick={() => onChange({ ...block, ordered: true })}
              >
                Numbered
              </button>
            </div>
          )}
          <Tag className="lesson-list wysiwyg-list">
            {block.items.map((item, itemIdx) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Positional list slots preserve cursor focus while typing.
              <li key={`${block.id}-li-${itemIdx}`} className="wysiwyg-list-item">
                <input
                  type="text"
                  className="wysiwyg-inline-input wysiwyg-list-input"
                  aria-label={`List item ${itemIdx + 1}`}
                  value={item}
                  placeholder="List item…"
                  onFocus={onFocusBlock}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && block.items.length < contentLimits.listItems) {
                      event.preventDefault();
                      const nextItems = [...block.items];
                      nextItems.splice(itemIdx + 1, 0, "");
                      onChange({ ...block, items: nextItems });
                    } else if (event.key === "Backspace" && item === "" && block.items.length > 1) {
                      event.preventDefault();
                      onChange({
                        ...block,
                        items: block.items.filter((_, pos) => pos !== itemIdx),
                      });
                    }
                  }}
                  onChange={(event) => {
                    const nextItems = block.items.map((existing, pos) =>
                      pos === itemIdx ? event.target.value : existing,
                    );
                    onChange({ ...block, items: nextItems });
                  }}
                />
                {isFocused && block.items.length > 1 && (
                  <button
                    type="button"
                    className="wysiwyg-pill-btn"
                    aria-label={`Remove list item ${itemIdx + 1}`}
                    onClick={() =>
                      onChange({
                        ...block,
                        items: block.items.filter((_, pos) => pos !== itemIdx),
                      })
                    }
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </Tag>
          {isFocused && (
            <button
              type="button"
              className="wysiwyg-pill-btn"
              disabled={block.items.length >= contentLimits.listItems}
              onClick={() => onChange({ ...block, items: [...block.items, "New item"] })}
            >
              + Add item
            </button>
          )}
        </div>
      );
    }

    case "image":
      return (
        <div className="wysiwyg-image-block">
          {block.src ? (
            <figure className="lesson-figure">
              {/* biome-ignore lint/performance/noImgElement: Allowlist-validated lesson image renders inline. */}
              <img src={block.src} alt={block.alt} className="lesson-image" loading="lazy" />
              <figcaption>
                <input
                  type="text"
                  className="wysiwyg-inline-input wysiwyg-caption-input"
                  aria-label="Caption (optional)"
                  value={block.caption ?? ""}
                  placeholder="Add an optional image caption…"
                  onFocus={onFocusBlock}
                  onChange={(event) => onChange({ ...block, caption: event.target.value })}
                />
              </figcaption>
            </figure>
          ) : (
            <p className="lesson-empty-note">Enter an image URL and alt text below.</p>
          )}
          <div className="wysiwyg-image-fields">
            <div className="field">
              <label htmlFor={`${idPrefix}-img-src`}>Image URL</label>
              <input
                id={`${idPrefix}-img-src`}
                className="input"
                value={block.src}
                placeholder="https://… or /full-stack-course.webp"
                onFocus={onFocusBlock}
                onChange={(event) => onChange({ ...block, src: event.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-img-alt`}>Alt text</label>
              <input
                id={`${idPrefix}-img-alt`}
                className="input"
                value={block.alt}
                placeholder="Describe what the image shows for screen readers"
                onFocus={onFocusBlock}
                onChange={(event) => onChange({ ...block, alt: event.target.value })}
              />
            </div>
          </div>
        </div>
      );

    case "callout":
      return (
        <aside className={`lesson-callout lesson-callout-${block.tone} wysiwyg-callout`}>
          <div className="wysiwyg-callout-head">
            <input
              type="text"
              className="wysiwyg-inline-input lesson-callout-title"
              aria-label="Callout title"
              value={block.title}
              maxLength={200}
              placeholder="Callout title…"
              onFocus={onFocusBlock}
              onChange={(event) => onChange({ ...block, title: event.target.value })}
            />
            {isFocused && (
              <div className="wysiwyg-inline-pills">
                {(["info", "tip", "warning"] as CalloutTone[]).map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    className="wysiwyg-pill-btn"
                    aria-pressed={block.tone === tone}
                    onClick={() => onChange({ ...block, tone })}
                  >
                    {tone[0].toUpperCase() + tone.slice(1)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <textarea
            className="wysiwyg-inline-textarea lesson-callout-body"
            aria-label="Callout text"
            rows={Math.max(2, block.text.split("\n").length)}
            value={block.text}
            placeholder="Write callout content…"
            onFocus={onFocusBlock}
            onChange={(event) => onChange({ ...block, text: event.target.value })}
          />
        </aside>
      );

    case "table":
      return (
        <div className="wysiwyg-table-block">
          <div className="scroll-region lesson-scroll">
            <table className="table-editor-grid">
              <thead>
                <tr>
                  {block.headers.map((header, colIdx) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: Table columns are edited in place by column index.
                    <th key={`${block.id}-eh-${colIdx}`}>
                      <input
                        className="wysiwyg-inline-input wysiwyg-table-header-input"
                        aria-label={`Column ${colIdx + 1} header`}
                        value={header}
                        onFocus={onFocusBlock}
                        onChange={(event) => {
                          const headers = block.headers.map((existing, pos) =>
                            pos === colIdx ? event.target.value : existing,
                          );
                          onChange({ ...block, headers });
                        }}
                      />
                    </th>
                  ))}
                  {isFocused && <th aria-label="Row actions" />}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIdx) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: Table rows are edited in place by row index.
                  <tr key={`${block.id}-er-${rowIdx}`}>
                    {block.headers.map((_, colIdx) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: Table cells are edited in place by row/col index.
                      <td key={`${block.id}-ec-${rowIdx}-${colIdx}`}>
                        <input
                          className="wysiwyg-inline-input wysiwyg-table-cell-input"
                          aria-label={`Row ${rowIdx + 1}, Column ${colIdx + 1}`}
                          value={row[colIdx] ?? ""}
                          onFocus={onFocusBlock}
                          onChange={(event) => {
                            const rows = block.rows.map((existingRow, rPos) =>
                              rPos === rowIdx
                                ? block.headers.map((__, cPos) =>
                                    cPos === colIdx
                                      ? event.target.value
                                      : (existingRow[cPos] ?? ""),
                                  )
                                : existingRow,
                            );
                            onChange({ ...block, rows });
                          }}
                        />
                      </td>
                    ))}
                    {isFocused && (
                      <td>
                        <button
                          type="button"
                          className="wysiwyg-pill-btn"
                          aria-label={`Remove table row ${rowIdx + 1}`}
                          disabled={block.rows.length <= 1}
                          onClick={() =>
                            onChange({
                              ...block,
                              rows: block.rows.filter((_, pos) => pos !== rowIdx),
                            })
                          }
                        >
                          ×
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {isFocused && (
            <div className="wysiwyg-inline-pills">
              <button
                type="button"
                className="wysiwyg-pill-btn"
                disabled={block.rows.length >= contentLimits.tableRows}
                onClick={() =>
                  onChange({ ...block, rows: [...block.rows, block.headers.map(() => "")] })
                }
              >
                + Row
              </button>
              <button
                type="button"
                className="wysiwyg-pill-btn"
                disabled={block.headers.length >= contentLimits.tableColumns}
                onClick={() =>
                  onChange({
                    ...block,
                    headers: [...block.headers, `Column ${block.headers.length + 1}`],
                    rows: block.rows.map((row) => [...row, ""]),
                  })
                }
              >
                + Column
              </button>
              <button
                type="button"
                className="wysiwyg-pill-btn"
                disabled={block.headers.length <= 1}
                onClick={() =>
                  onChange({
                    ...block,
                    headers: block.headers.slice(0, -1),
                    rows: block.rows.map((row) => row.slice(0, -1)),
                  })
                }
              >
                − Column
              </button>
            </div>
          )}
        </div>
      );

    case "divider":
      return <hr className="lesson-divider" />;

    case "code":
      return (
        <div className="lesson-code-block wysiwyg-code-block">
          <div className="wysiwyg-code-header">
            <input
              type="text"
              className="wysiwyg-inline-input wysiwyg-code-lang-input"
              aria-label="Language"
              value={block.language}
              maxLength={40}
              placeholder="language (e.g. javascript)"
              onFocus={onFocusBlock}
              onChange={(event) => onChange({ ...block, language: event.target.value })}
            />
          </div>
          <div className="scroll-region">
            <textarea
              className="wysiwyg-code-textarea"
              aria-label="Code example"
              rows={Math.max(3, block.code.split("\n").length)}
              spellCheck={false}
              value={block.code}
              onFocus={onFocusBlock}
              onChange={(event) => onChange({ ...block, code: event.target.value })}
            />
          </div>
        </div>
      );

    case "interactive":
      return <InteractiveLessonEditor files={block.files} onChange={(files) => onChange({ ...block, files })} />;
    case "markdown":
    case "html":
      return (
        <div className="wysiwyg-source-block">
          <div className="wysiwyg-source-preview">
            <LessonBlockView block={block} />
          </div>
          <div className="wysiwyg-source-footer">
            <button
              type="button"
              className="wysiwyg-pill-btn"
              aria-expanded={editingSource}
              onClick={() => {
                onFocusBlock();
                setEditingSource((open) => !open);
              }}
            >
              {editingSource
                ? "Hide source"
                : `Edit ${block.type === "html" ? "HTML" : "Markdown"} source`}
            </button>
          </div>
          {editingSource && (
            <div className="field">
              <label htmlFor={`${idPrefix}-src`}>
                {block.type === "html"
                  ? "HTML source (allowlisted tags, preserved verbatim)"
                  : "Markdown source (preserved verbatim)"}
              </label>
              <textarea
                id={`${idPrefix}-src`}
                className="input code-textarea"
                rows={4}
                spellCheck={false}
                value={block.source}
                onFocus={onFocusBlock}
                onChange={(event) => onChange({ ...block, source: event.target.value })}
              />
            </div>
          )}
        </div>
      );
  }
}

type LessonCanvasProps = {
  slug: string;
  courseTitle: string;
  milestoneTitle: string;
  levelTitle: string;
  activity: Activity;
  levelActivities: Activity[];
  mcpStatus: McpConnectionStatus | null;
  onMcpStatusChange: (status: McpConnectionStatus) => void;
  onChange: (activity: Activity) => void;
};

export function LessonCanvas({
  slug,
  courseTitle,
  milestoneTitle,
  levelTitle,
  activity,
  levelActivities,
  mcpStatus,
  onMcpStatusChange,
  onChange,
}: LessonCanvasProps) {
  const [mode, setMode] = useState<"visual" | "raw" | "render">("visual");
  const [rawDraft, setRawDraft] = useState(() => serializeLessonSource(activity.blocks ?? []));
  const [rawDirty, setRawDirty] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showMcp, setShowMcp] = useState(false);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [dragBlockId, setDragBlockId] = useState<string | null>(null);
  const [dropBlockId, setDropBlockId] = useState<string | null>(null);
  const [inserterAt, setInserterAt] = useState<number | null>(null);

  const blocks = activity.blocks ?? [];
  const serialized = useMemo(() => serializeLessonSource(blocks), [blocks]);
  const diagnostics = useMemo(() => inspectLessonHtmlDiagnostics(blocks), [blocks]);
  const exerciseChoices = levelActivities.filter(({ kind }) => kind === "quiz" || kind === "coding");

  const updateBlocks = (nextBlocks: LessonBlock[]) => {
    onChange({ ...activity, blocks: nextBlocks });
  };

  const openRawMode = () => {
    setRawDraft(serialized);
    setRawDirty(false);
    setMode("raw");
  };

  const syncRawDraft = () => {
    if (rawDirty) {
      const parsed = parseLessonSource(rawDraft, blocks);
      updateBlocks(parsed);
      setRawDirty(false);
    }
  };

  const openVisualMode = () => {
    syncRawDraft();
    setMode("visual");
  };

  const openRenderMode = () => {
    syncRawDraft();
    setMode("render");
  };

  const handleRawChange = (value: string) => {
    setRawDraft(value);
    setRawDirty(true);
    const parsed = parseLessonSource(value, blocks);
    updateBlocks(parsed);
  };

  const handleCopySource = async () => {
    const sourceText = mode === "raw" ? rawDraft : serialized;
    try {
      await navigator.clipboard.writeText(sourceText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const insertBlockAt = (position: number, type: LessonBlockType) => {
    if (blocks.length >= contentLimits.blocks) return;
    const created = createLessonBlock(type);
    const nextBlocks = [...blocks];
    nextBlocks.splice(position, 0, created);
    updateBlocks(nextBlocks);
    setFocusedBlockId(created.id);
    setInserterAt(null);
    if (mode === "raw") {
      setRawDraft(serializeLessonSource(nextBlocks));
      setRawDirty(false);
    }
  };

  return (
    <div className="canvas-editor">
      <div className="wysiwyg-top-bar">
        <div className="wysiwyg-top-meta">
          <p className="course-kicker">
            {milestoneTitle} · {levelTitle}
          </p>
          <div className="wysiwyg-activity-controls">
            <label className="wysiwyg-compact-select">
              <span className="visually-hidden">Activity type</span>
              <select
                className="wysiwyg-select"
                aria-label="Activity type"
                value={activity.kind}
                onChange={(event) => {
                  const kind = event.target.value;
                  if (isActivityKind(kind)) onChange({ ...activity, kind });
                }}
              >
                {Object.entries(activityKinds)
                  .filter(([value]) => value !== "coding")
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label className="wysiwyg-required-toggle">
              <input
                type="checkbox"
                checked={activity.required}
                onChange={(event) => onChange({ ...activity, required: event.target.checked })}
              />{" "}
              Required
            </label>
          </div>
        </div>

        <div className="source-toolbar" role="toolbar" aria-label="Lesson authoring controls">
          <div className="segmented-control">
            <button
              type="button"
              className="segmented-button"
              aria-pressed={mode === "visual"}
              onClick={openVisualMode}
            >
              Visual
            </button>
            <button
              type="button"
              className="segmented-button"
              aria-pressed={mode === "raw"}
              onClick={openRawMode}
            >
              Raw
            </button>
            <button
              type="button"
              className="segmented-button"
              aria-pressed={mode === "render"}
              onClick={openRenderMode}
            >
              Render
            </button>
          </div>

          <Button
            variant="quiet"
            className="compact-button"
            onClick={handleCopySource}
            aria-label="Copy source"
          >
            {copied ? "Copied source" : "Copy source"}
          </Button>

          <Button
            variant="quiet"
            className="compact-button"
            aria-expanded={showMcp}
            onClick={() => setShowMcp((open) => !open)}
          >
            MCP Connector
          </Button>

          <div className="toolbar-mcp-status">
            <McpStatusBadge status={mcpStatus} />
          </div>
        </div>
      </div>

      <details className="panel lesson-progress-panel">
        <summary>Lesson completion</summary>
        <label className="field">Lesson completion XP
          <input className="input" type="number" min={0} max={1000} value={activity.xp ?? 0}
            onChange={(event) => onChange({ ...activity, xp: Math.max(0, Math.min(1000, Math.trunc(Number(event.target.value) || 0))) })} />
        </label>
        <label className="field">Finish action
          <select className="input" value={activity.finishMode ?? "button"}
            onChange={(event) => onChange({ ...activity, finishMode: event.target.value === "script" ? "script" : "button" })}>
            <option value="button">Train-e finish button</option>
            <option value="script">Interactive lesson script</option>
          </select>
        </label>
        {activity.finishMode === "script" && <p>Call <code>trainE.finish()</code> from the interactive lesson’s JavaScript.</p>}
        {exerciseChoices.length ? <fieldset className="lesson-progress-panel">
          <legend>Attach exercises from this level</legend>
          {exerciseChoices.map((exercise) => {
            const attached = activity.exercises?.find(({ activityId }) => activityId === exercise.id);
            return <div key={exercise.id} className="lesson-progress-panel">
              <label><input type="checkbox" checked={Boolean(attached)} onChange={() => onChange({
                ...activity,
                exercises: attached ? (activity.exercises ?? []).filter(({ activityId }) => activityId !== exercise.id)
                  : [...(activity.exercises ?? []), { activityId: exercise.id, required: true }],
              })} /> {exercise.title}</label>
              {attached && <>
                <label><input type="checkbox" checked={attached.required} onChange={(event) => onChange({
                  ...activity, exercises: (activity.exercises ?? []).map((item) => item.activityId === exercise.id
                    ? { ...item, required: event.target.checked } : item),
                })} /> Required to finish</label>
                <code>{`trainE.openExercise(${JSON.stringify(exercise.id)})`}</code>
              </>}
            </div>;
          })}
        </fieldset> : <p>Add a quiz or coding problem to this level to attach it here.</p>}
      </details>

      {showMcp && (
        <McpConnectorPanel
          slug={slug}
          courseTitle={courseTitle}
          milestoneTitle={milestoneTitle}
          levelTitle={levelTitle}
          activityTitle={activity.title}
          activityKind={activity.kind}
          existingBlocks={blocks}
          initialStatus={mcpStatus}
          onStatusChange={onMcpStatusChange}
          onApplyBlocks={(proposedBlocks) => {
            updateBlocks(proposedBlocks);
            setRawDraft(serializeLessonSource(proposedBlocks));
            setRawDirty(false);
          }}
        />
      )}

      {(diagnostics.strippedTags.length > 0 || diagnostics.strippedAttributes.length > 0) && (
        <div className="auth-feedback auth-error" role="status">
          Unsupported HTML filtered by the allowlist:
          {diagnostics.strippedTags.length > 0
            ? ` tags (${diagnostics.strippedTags.join(", ")})`
            : ""}
          {diagnostics.strippedAttributes.length > 0
            ? ` attributes (${diagnostics.strippedAttributes.join(", ")})`
            : ""}
          .
        </div>
      )}

      {mode === "raw" ? (
        <section className="panel raw-editor-pane" aria-label="Raw Markdown and HTML source">
          <div className="raw-pane-head">
            <h2>Raw source (Markdown + allowlisted HTML)</h2>
            <p className="raw-allowlist-note">Allowed HTML: {allowedHtmlSummary}</p>
          </div>
          <div className="field">
            <label htmlFor={`raw-source-${activity.id}`}>Lesson source</label>
            <textarea
              id={`raw-source-${activity.id}`}
              className="input code-textarea raw-source-textarea"
              rows={20}
              spellCheck={false}
              value={rawDraft}
              onChange={(event) => handleRawChange(event.target.value)}
              placeholder="Write Markdown and allowlisted HTML blocks separated by blank lines…"
            />
          </div>
        </section>
      ) : mode === "render" ? (
        <section className="panel live-canvas-pane" aria-label="Live lesson canvas">
          <p className="course-kicker">Rendered lesson preview</p>
          <h2 className="canvas-preview-title">{activity.title.trim() || "Untitled lesson"}</h2>
          <LessonRenderer blocks={blocks} />
        </section>
      ) : (
        <section className="wysiwyg-page panel" aria-label="Lesson canvas">
          <header className="wysiwyg-doc-header">
            <h1
              className="wysiwyg-heading-shell"
              aria-label={activity.title.trim() || "Untitled lesson"}
            >
              <input
                type="text"
                className="wysiwyg-inline-input wysiwyg-doc-title"
                aria-label="Lesson title"
                value={activity.title}
                maxLength={limits.title}
                required
                placeholder="Untitled lesson"
                onChange={(event) => onChange({ ...activity, title: event.target.value })}
              />
            </h1>
          </header>

          {blocks.length === 0 ? (
            <p className="lesson-empty-note">
              Click any block below to start writing directly on the page, switch to Raw source, or
              use the MCP Connector.
            </p>
          ) : (
            <div className="wysiwyg-block-stream">
              {blocks.map((block, index) => {
                const isFocused = focusedBlockId === block.id;
                const isDropTarget = dropBlockId === block.id && dragBlockId !== block.id;

                return (
                  <div key={block.id} className="wysiwyg-block-slot">
                    <article
                      className="wysiwyg-block"
                      data-focused={isFocused}
                      data-drop-target={isDropTarget}
                      aria-label={`${lessonBlockLabels[block.type]} block ${index + 1}`}
                      draggable
                      onDragStart={(event) => {
                        setDragBlockId(block.id);
                        event.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(event) => {
                        if (!dragBlockId || dragBlockId === block.id) return;
                        event.preventDefault();
                        setDropBlockId(block.id);
                      }}
                      onDrop={(event) => {
                        if (!dragBlockId || dragBlockId === block.id) return;
                        event.preventDefault();
                        updateBlocks(reorderById(blocks, dragBlockId, block.id));
                        setDragBlockId(null);
                        setDropBlockId(null);
                      }}
                      onDragEnd={() => {
                        setDragBlockId(null);
                        setDropBlockId(null);
                      }}
                      onPointerDown={() => setFocusedBlockId(block.id)}
                      onFocusCapture={() => setFocusedBlockId(block.id)}
                    >
                      <div className="wysiwyg-block-rail">
                        <span
                          className="wysiwyg-drag-handle"
                          title="Drag to reorder block"
                          aria-hidden="true"
                        >
                          ⋮⋮
                        </span>
                        <span className="wysiwyg-block-type-tag">
                          {lessonBlockLabels[block.type]}
                        </span>
                        <div className="wysiwyg-rail-actions">
                          <button
                            type="button"
                            className="wysiwyg-rail-btn"
                            disabled={index === 0}
                            aria-label={`Move block ${index + 1} up`}
                            onClick={(event) => {
                              event.stopPropagation();
                              updateBlocks(shift(blocks, index, -1));
                            }}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="wysiwyg-rail-btn"
                            disabled={index === blocks.length - 1}
                            aria-label={`Move block ${index + 1} down`}
                            onClick={(event) => {
                              event.stopPropagation();
                              updateBlocks(shift(blocks, index, 1));
                            }}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="wysiwyg-rail-btn"
                            disabled={blocks.length >= contentLimits.blocks}
                            aria-label={`Duplicate block ${index + 1}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              const copy = duplicateBlock(block);
                              const next = [...blocks];
                              next.splice(index + 1, 0, copy);
                              updateBlocks(next);
                              setFocusedBlockId(copy.id);
                            }}
                          >
                            ⧉
                          </button>
                          <button
                            type="button"
                            className="wysiwyg-rail-btn wysiwyg-rail-danger"
                            aria-label={`Remove block ${index + 1}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              updateBlocks(blocks.filter((item) => item.id !== block.id));
                              if (focusedBlockId === block.id) setFocusedBlockId(null);
                            }}
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      <div className="wysiwyg-block-content">
                        <WysiwygBlockSurface
                          block={block}
                          index={index}
                          isFocused={isFocused}
                          onFocusBlock={() => setFocusedBlockId(block.id)}
                          onChange={(updated) =>
                            updateBlocks(
                              blocks.map((existing) =>
                                existing.id === block.id ? updated : existing,
                              ),
                            )
                          }
                        />
                      </div>
                    </article>

                    <div className="wysiwyg-between-inserter">
                      <button
                        type="button"
                        className="wysiwyg-between-btn"
                        aria-expanded={inserterAt === index + 1}
                        aria-label={`Insert block after block ${index + 1}`}
                        onClick={() =>
                          setInserterAt((current) => (current === index + 1 ? null : index + 1))
                        }
                      >
                        +
                      </button>
                      {inserterAt === index + 1 && (
                        <div className="wysiwyg-inline-picker">
                          {[...visualBlockPalette, ...sourceBlockPalette].map((type) => (
                            <button
                              key={type}
                              type="button"
                              className="wysiwyg-pill-btn"
                              onClick={() => insertBlockAt(index + 1, type)}
                            >
                              + {lessonBlockLabels[type]}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <section className="block-insert-bar" aria-label="Insert lesson block">
            <p className="block-insert-label">Add visual block</p>
            <div className="block-insert-buttons">
              {visualBlockPalette.map((type) => (
                <button
                  key={type}
                  type="button"
                  className="wysiwyg-palette-btn"
                  disabled={blocks.length >= contentLimits.blocks}
                  onClick={() => insertBlockAt(blocks.length, type)}
                >
                  + {lessonBlockLabels[type]}
                </button>
              ))}
            </div>
            <p className="block-insert-label">Add source block</p>
            <div className="block-insert-buttons">
              {sourceBlockPalette.map((type) => (
                <button
                  key={type}
                  type="button"
                  className="wysiwyg-palette-btn"
                  disabled={blocks.length >= contentLimits.blocks}
                  onClick={() => insertBlockAt(blocks.length, type)}
                >
                  + {lessonBlockLabels[type]}
                </button>
              ))}
            </div>
          </section>
        </section>
      )}
    </div>
  );
}
