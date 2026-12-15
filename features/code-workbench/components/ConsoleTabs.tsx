"use client";

import { useId, useRef } from "react";
import type { DebugStep, ExecutionResult, SubmissionResult, TestCase } from "../types/workbench";

const tabs = ["Input", "Output", "Errors", "Test Cases", "Debug"] as const;
export type ConsoleTab = (typeof tabs)[number];

export function ConsoleTabs({
  tab,
  select,
  stdin,
  setStdin,
  samples,
  result,
  submission,
  debug,
  stepIndex,
  jump,
  children,
}: {
  tab: ConsoleTab;
  select: (tab: ConsoleTab) => void;
  stdin: string;
  setStdin: (value: string) => void;
  samples: TestCase[];
  result?: ExecutionResult;
  submission?: SubmissionResult;
  debug?: DebugStep;
  stepIndex?: number;
  jump: (line: number) => void;
  children?: React.ReactNode;
}) {
  const prefix = useId();
  const tabRefs = useRef<Partial<Record<ConsoleTab, HTMLButtonElement | null>>>({});
  const visible = tabs.filter((name) => name !== "Debug" || debug);
  const errors = [result?.stderr, result?.compileOutput].filter(Boolean).join("\n");
  const lineNumbers = [
    ...new Set(
      Array.from(
        errors.matchAll(/(?:\bline\s+|(?:^|[./\w-]\.(?:py|js|cpp|java)):)\s*(\d+)/gim),
        (match) => Number(match[1]) - (result?.sourceLineOffset ?? 0),
      ),
    ),
  ].filter((line) => line > 0);
  return (
    <div className="cw-console">
      <div className="cw-tabs" role="tablist" aria-label="Execution console">
        {visible.map((name, index) => (
          <button
            type="button"
            key={name}
            id={`${prefix}-tab-${index}`}
            role="tab"
            ref={(node) => {
              tabRefs.current[name] = node;
            }}
            aria-selected={name === tab}
            tabIndex={name === tab ? 0 : -1}
            aria-controls={`${prefix}-panel`}
            onClick={() => select(name)}
            onKeyDown={(event) => {
              const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (!offset && event.key !== "Home" && event.key !== "End") return;
              event.preventDefault();
              const target =
                event.key === "Home"
                  ? visible[0]
                  : event.key === "End"
                    ? visible.at(-1)
                    : visible[(index + offset + visible.length) % visible.length];
              if (target) {
                select(target);
                tabRefs.current[target]?.focus();
              }
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div
        className="cw-console-content"
        id={`${prefix}-panel`}
        role="tabpanel"
        aria-labelledby={`${prefix}-tab-${visible.indexOf(tab)}`}
      >
        {tab === "Input" && (
          <>
            <div className="cw-row">
              {samples.map((sample, index) => (
                <button
                  type="button"
                  // biome-ignore lint/suspicious/noArrayIndexKey: Duplicate sample inputs are valid and ordered.
                  key={`${index}-${sample.input}`}
                  onClick={() => setStdin(sample.input)}
                >
                  Sample {index + 1}
                </button>
              ))}
            </div>
            <label>
              Custom stdin
              <textarea
                maxLength={12_000}
                value={stdin}
                onChange={(event) => setStdin(event.target.value)}
                rows={4}
              />
            </label>
          </>
        )}
        {tab === "Output" &&
          (result ? (
            <>
              <div className="cw-row">
                <span className="cw-pill" data-verdict={result.status}>
                  {result.status}
                </span>
                <span>{result.timeMs ?? "—"} ms</span>
                <span>{result.memoryKb ?? "—"} KB</span>
                <span>Exit {result.exitCode ?? "—"}</span>
              </div>
              <pre>{result.stdout || "No standard output."}</pre>
            </>
          ) : (
            <p>Run the code to see its output.</p>
          ))}
        {tab === "Errors" && (
          <>
            {lineNumbers.length > 0 && (
              <div className="cw-row">
                {lineNumbers.map((line) => (
                  <button type="button" key={line} onClick={() => jump(line)}>
                    Line {line}
                  </button>
                ))}
              </div>
            )}
            <pre>{errors || "No errors reported."}</pre>
          </>
        )}
        {tab === "Test Cases" &&
          (submission ? (
            <>
              <div className="cw-row">
                <span className="cw-pill" data-verdict={submission.status}>
                  {submission.status}
                </span>
                <strong>
                  {submission.passed} / {submission.total} passed
                </strong>
                <span>
                  Peak {submission.timeMs ?? "—"} ms · {submission.memoryKb ?? "—"} KB
                </span>
              </div>
              {submission.cases.map((item) => (
                <details key={item.index}>
                  <summary>
                    Case {item.index + 1} · {item.hidden ? "Hidden · " : ""}
                    {item.status}
                    {item.timeMs !== null && ` · ${item.timeMs} ms`}
                    {item.memoryKb !== null && ` · ${item.memoryKb} KB`}
                  </summary>
                  {item.hidden ? (
                    <p>Hidden case details are private.</p>
                  ) : (
                    <>
                      <p>Input</p>
                      <pre>{item.input}</pre>
                      <p>Expected</p>
                      <pre>{item.expected}</pre>
                      <p>Actual</p>
                      <pre className={item.actual !== item.expected ? "cw-different" : undefined}>
                        {item.actual}
                      </pre>
                    </>
                  )}
                </details>
              ))}
            </>
          ) : (
            <p>Submit the code to see test results.</p>
          ))}
        {tab === "Debug" && debug && (
          <>
            <h3>
              Step {(stepIndex ?? 0) + 1} · Line {debug.line}
            </h3>
            <h4>Variables</h4>
            <dl>
              {Object.entries(debug.locals).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <h4>Call stack</h4>
            <ol>
              {debug.stack.map((frame, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Recursive frames can have identical names and lines.
                <li key={`${index}-${frame.line}`}>
                  {frame.name} · line {frame.line}
                </li>
              ))}
            </ol>
            <h4>Console output</h4>
            <pre>{debug.stdout}</pre>
          </>
        )}
        {children}
      </div>
    </div>
  );
}
