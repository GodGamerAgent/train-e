"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { themeStyle, workbenchTheme } from "../theme/themes";
import { parseProblem } from "../types/validation";
import {
  languageKeys,
  languages,
  type Language,
  type Problem,
  type TestCase,
} from "../types/workbench";

const starter = {
  id: "",
  title: "",
  slug: "",
  difficulty: "Easy",
  tags: [],
  statement: "",
  constraints: "",
  timeMs: 1000,
  memoryMb: 64,
  templates: {
    python: { starterCode: "# Read from stdin and print your answer.\n" },
    javascript: { starterCode: "// Read stdin and use print() for output.\n" },
    cpp: { starterCode: "#include <iostream>\nint main() {\n    return 0;\n}\n" },
    java: {
      starterCode: "public class Main {\n    public static void main(String[] args) {\n    }\n}\n",
    },
  },
  cases: [
    { input: "", expectedOutput: "", isHidden: false },
    { input: "", expectedOutput: "", isHidden: true },
  ],
} satisfies Problem;

export function QuestionConfigurator({
  problemId,
  close,
  saved,
}: {
  problemId?: string;
  close: () => void;
  saved: (slug: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState<Problem>(starter);
  const [tags, setTags] = useState("");
  const [language, setLanguage] = useState<Language>("python");
  const [loading, setLoading] = useState(Boolean(problemId));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (!problemId) return;
    const abort = new AbortController();
    fetch(`/api/workbench/problems?id=${encodeURIComponent(problemId)}&edit=1`, {
      signal: abort.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setValue(body.problem);
        setTags(body.problem.tags.join(", "));
      })
      .catch((error: Error) => {
        if (!abort.signal.aborted) setError(error.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [problemId]);

  function patch(fields: Partial<Problem>) {
    setValue((current) => ({ ...current, ...fields }));
  }
  function updateCase(index: number, fields: Partial<TestCase>) {
    patch({
      cases: value.cases.map((item, position) =>
        position === index ? { ...item, ...fields } : item,
      ),
    });
  }
  function moveCase(index: number, offset: number) {
    const next = [...value.cases];
    const target = index + offset;
    [next[index], next[target]] = [next[target], next[index]];
    patch({ cases: next });
  }
  const definition = () => ({
    ...value,
    tags: tags
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  });

  async function save() {
    const data = parseProblem(definition());
    if (!data) {
      setError(
        "Check the slug, limits, description, language templates, and public and hidden cases.",
      );
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/workbench/problems", {
        method: problemId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, id: problemId }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      saved(body.problem.slug);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save the problem.");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      className="code-workbench cw-configurator"
      ref={dialog}
      onClose={close}
      style={themeStyle(
        workbenchTheme(
          typeof document !== "undefined" && document.documentElement.dataset.theme === "light"
            ? "light-clean"
            : "dark-modern",
        ),
      )}
      aria-labelledby="configure-question-title"
    >
      <div className="cw-toolbar">
        <h2 id="configure-question-title">Configure question</h2>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
      {loading && (
        <p role="status" className="cw-empty">
          Loading question…
        </p>
      )}
      {!loading && (!problemId || value.id) && (
        <form
          className="cw-config-content"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="cw-config-grid">
            <label>
              Title
              <input
                required
                maxLength={160}
                value={value.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <label>
              Slug
              <input
                required
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                maxLength={80}
                value={value.slug}
                onChange={(e) => patch({ slug: e.target.value })}
              />
            </label>
            <label>
              Difficulty
              <select
                value={value.difficulty}
                onChange={(e) => patch({ difficulty: e.target.value as Problem["difficulty"] })}
              >
                <option>Easy</option>
                <option>Medium</option>
                <option>Hard</option>
              </select>
            </label>
            <label>
              Tags (comma separated)
              <input value={tags} onChange={(e) => setTags(e.target.value)} />
            </label>
            <label>
              Time limit (ms)
              <input
                type="number"
                min={100}
                max={3000}
                value={value.timeMs}
                onChange={(e) => patch({ timeMs: e.target.valueAsNumber })}
              />
            </label>
            <label>
              Memory limit (MB)
              <input
                type="number"
                min={16}
                max={256}
                value={value.memoryMb}
                onChange={(e) => patch({ memoryMb: e.target.valueAsNumber })}
              />
            </label>
          </div>
          <div className="cw-config-grid">
            <label>
              Problem Markdown
              <textarea
                rows={8}
                required
                maxLength={20_000}
                value={value.statement}
                onChange={(e) => patch({ statement: e.target.value })}
              />
            </label>
            <section className="cw-problem" aria-label="Problem preview">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{value.statement}</ReactMarkdown>
            </section>
          </div>
          <label>
            Constraints Markdown
            <textarea
              rows={3}
              maxLength={6000}
              value={value.constraints}
              onChange={(e) => patch({ constraints: e.target.value })}
            />
          </label>
          <h3>Language templates</h3>
          <section className="cw-row" aria-label="Template language">
            {languageKeys.map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={key === language}
                onClick={() => setLanguage(key)}
              >
                {languages[key].label}
              </button>
            ))}
          </section>
          <label className="cw-check">
            <input
              type="checkbox"
              checked={Boolean(value.templates[language])}
              onChange={(e) => {
                const templates = { ...value.templates };
                if (e.target.checked) templates[language] = { starterCode: "" };
                else delete templates[language];
                patch({ templates });
              }}
            />
            Enable {languages[language].label}
          </label>
          {value.templates[language] && (
            <div className="cw-config-grid">
              <label>
                Starter code
                <textarea
                  rows={6}
                  maxLength={12_000}
                  value={value.templates[language]?.starterCode}
                  onChange={(e) =>
                    patch({
                      templates: {
                        ...value.templates,
                        [language]: { ...value.templates[language], starterCode: e.target.value },
                      },
                    })
                  }
                />
              </label>
              <label>
                Driver code (optional)
                <textarea
                  rows={6}
                  maxLength={12_000}
                  value={value.templates[language]?.driverCode ?? ""}
                  onChange={(e) =>
                    patch({
                      templates: {
                        ...value.templates,
                        [language]: {
                          starterCode: value.templates[language]?.starterCode ?? "",
                          driverCode: e.target.value,
                        },
                      },
                    })
                  }
                />
              </label>
            </div>
          )}
          <small>
            Use {"{{CODE}}"} to place the solution in the driver, or append the driver after it.
            Keep secrets and hidden cases in test configuration.
          </small>
          <h3>Test cases</h3>
          {value.cases.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Controlled fields follow the case order.
            <fieldset className="cw-case" key={index}>
              <legend>Case {index + 1}</legend>
              <div className="cw-config-grid">
                <label>
                  Input
                  <textarea
                    rows={3}
                    maxLength={12_000}
                    value={item.input}
                    onChange={(e) => updateCase(index, { input: e.target.value })}
                  />
                </label>
                <label>
                  Expected output
                  <textarea
                    rows={3}
                    maxLength={12_000}
                    value={item.expectedOutput}
                    onChange={(e) => updateCase(index, { expectedOutput: e.target.value })}
                  />
                </label>
              </div>
              <div className="cw-row">
                <label className="cw-check">
                  <input
                    type="checkbox"
                    checked={item.isHidden}
                    onChange={(e) => updateCase(index, { isHidden: e.target.checked })}
                  />
                  Hidden
                </label>
                <button type="button" disabled={index === 0} onClick={() => moveCase(index, -1)}>
                  Move up
                </button>
                <button
                  type="button"
                  disabled={index === value.cases.length - 1}
                  onClick={() => moveCase(index, 1)}
                >
                  Move down
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patch({ cases: value.cases.filter((_, position) => position !== index) })
                  }
                >
                  Remove
                </button>
              </div>
            </fieldset>
          ))}
          <div className="cw-row">
            <button
              type="button"
              disabled={value.cases.length >= 16}
              onClick={() =>
                patch({
                  cases: [...value.cases, { input: "", expectedOutput: "", isHidden: false }],
                })
              }
            >
              Add case
            </button>
            <button
              type="button"
              onClick={() => {
                const data = parseProblem(definition());
                if (!data) {
                  setError("Complete the problem before exporting.");
                  return;
                }
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = `${data.slug}.json`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Export JSON
            </button>
            <label>
              Import JSON
              <input
                type="file"
                accept="application/json,.json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  e.target.value = "";
                  try {
                    if (file.size > 512_000) throw new Error("Large file");
                    const data = parseProblem(JSON.parse(await file.text()));
                    if (!data) throw new Error("Invalid problem");
                    setValue({ ...data, id: problemId ?? "" });
                    setTags(data.tags.join(", "));
                    setError("");
                  } catch {
                    setError("This file does not contain a valid workbench problem.");
                  }
                }}
              />
            </label>
          </div>
          <button type="submit" className="cw-primary" disabled={pending}>
            {pending ? "Saving…" : "Save question"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="cw-error">
          {error}
        </p>
      )}
    </dialog>
  );
}
