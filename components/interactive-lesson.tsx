"use client";

import { useEffect, useId, useRef, useState } from "react";
import { contentLimits, type InteractiveSource } from "@/lib/courses/content";
import { Button } from "./ui";

function rendererUrl(site: Location) {
  const configured =
    process.env.NEXT_PUBLIC_LESSON_FRAME_URL ||
    (process.env.NODE_ENV === "development" ? "http://127.0.0.1:3001" : "");
  if (!configured) return "";
  try {
    const url = new URL(configured);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.hostname === site.hostname ||
      url.username ||
      url.password ||
      (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    )
      return "";
    return new URL("/lesson", url).href;
  } catch {
    return "";
  }
}

export type LessonFrameActions = { openExercise?: (id: string) => void; finish?: () => void };

export function InteractiveLesson({ files, actions }: { files: InteractiveSource; actions?: LessonFrameActions }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => setSrc(rendererUrl(window.location)), []);
  if (src === undefined) return <p role="status">Preparing interactive lesson…</p>;
  if (!src) return <p role="status">The interactive lesson renderer is unavailable.</p>;
  return <LessonFrame key={JSON.stringify(files)} files={files} src={src} actions={actions} />;
}

function LessonFrame({ files, src, actions }: { files: InteractiveSource; src: string; actions?: LessonFrameActions }) {
  const sent = useRef(false);
  const channel = useRef<MessageChannel | null>(null);
  const currentActions = useRef(actions);
  useEffect(() => { currentActions.current = actions; }, [actions]);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setStatus((current) => (current === "loading" ? "unavailable" : current)),
      6_000,
    );
    return () => {
      window.clearTimeout(timeout);
      channel.current?.port1.close();
    };
  }, []);

  return (
    <div className="interactive-lesson-frame">
      {status === "unavailable" && <p role="status">Could not start the interactive lesson.</p>}
      <iframe
        title="Interactive lesson"
        src={src}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        onLoad={(event) => {
          const child = event.currentTarget.contentWindow;
          if (sent.current) { channel.current?.port1.close(); return; }
          if (!child) return;
          sent.current = true;
          const port = new MessageChannel();
          channel.current = port;
          port.port1.onmessage = ({ data }) => {
            if (data === "rendered") setStatus("ready");
            else if (data?.type === "finish") currentActions.current?.finish?.();
            else if (data?.type === "open-exercise" && typeof data.activityId === "string")
              currentActions.current?.openExercise?.(data.activityId);
          };
          // A sandboxed document has an opaque origin. Deliver once to this specific window.
          child.postMessage({ type: "train-e:render-lesson", files }, "*", [port.port2]);
        }}
      />
    </div>
  );
}

const sources = [
  { key: "html", label: "HTML", extension: ".html" },
  { key: "css", label: "CSS", extension: ".css" },
  { key: "js", label: "JavaScript", extension: ".js" },
] as const;

export function InteractiveLessonEditor({
  files,
  onChange,
}: {
  files: InteractiveSource;
  onChange: (next: InteractiveSource) => void;
}) {
  const prefix = useId();
  const [source, setSource] = useState<(typeof sources)[number]>(sources[0]);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{
    files: InteractiveSource;
    revision: number;
  }>();
  const [viewport, setViewport] = useState("available");
  const savedFiles = useRef(files);
  const uploadVersion = useRef(0);
  useEffect(() => {
    savedFiles.current = files;
  }, [files]);
  useEffect(
    () => () => {
      uploadVersion.current++;
    },
    [],
  );

  function update(key: keyof InteractiveSource, value: string) {
    const next = { ...savedFiles.current, [key]: value };
    savedFiles.current = next;
    onChange(next);
  }

  async function upload(file: File, field: (typeof sources)[number]) {
    const request = ++uploadVersion.current;
    setError("");
    if (!file.name.toLowerCase().endsWith(field.extension) || file.size > 160_000) {
      setError(
        `Choose a ${field.extension} file with at most ${contentLimits.interactiveFile.toLocaleString()} characters.`,
      );
      return;
    }
    try {
      const text = await file.text();
      if (request !== uploadVersion.current) return;
      if (text.length > contentLimits.interactiveFile || text.includes("\0")) {
        setError(
          `${field.label} must be a text file of at most ${contentLimits.interactiveFile.toLocaleString()} characters.`,
        );
        return;
      }
      update(field.key, text);
    } catch {
      if (request === uploadVersion.current) setError("Could not read the file. Try again.");
    }
  }

  return (
    <div className="interactive-lesson-editor">
      <fieldset className="segmented-control" aria-label="Lesson source language">
        {sources.map((item) => (
          <button
            key={item.key}
            type="button"
            className="segmented-button"
            aria-pressed={item.key === source.key}
            onClick={() => {
              setSource(item);
              setError("");
            }}
          >
            {item.label}
          </button>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={`${prefix}-code`}>{source.label} source</label>
        <textarea
          id={`${prefix}-code`}
          rows={7}
          className="input code-textarea"
          spellCheck={false}
          value={files[source.key]}
          maxLength={contentLimits.interactiveFile}
          onChange={(event) => {
            uploadVersion.current++;
            update(source.key, event.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor={`${prefix}-upload`}>Upload {source.label} file</label>
        <input
          id={`${prefix}-upload`}
          type="file"
          accept={source.extension}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void upload(file, source);
          }}
        />
        {error && (
          <small className="field-error" role="alert">
            {error}
          </small>
        )}
      </div>
      <div className="interactive-lesson-preview-controls">
        <Button
          variant="secondary"
          onClick={() => setPreview({ files, revision: (preview?.revision ?? 0) + 1 })}
        >
          Run preview
        </Button>
        {preview && (
          <label>
            Preview width{" "}
            <select
              className="input"
              value={viewport}
              onChange={(event) => setViewport(event.target.value)}
            >
              <option value="available">Available width</option>
              <option value="phone">Phone (375 px)</option>
            </select>
          </label>
        )}
      </div>
      {preview && (
        <div className="interactive-lesson-preview" data-viewport={viewport}>
          <InteractiveLesson key={preview.revision} files={preview.files} />
        </div>
      )}
    </div>
  );
}
