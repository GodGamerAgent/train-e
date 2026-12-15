"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Bug, Code, PanelLeftClose, PanelLeftOpen, Play, Send, Settings } from "lucide-react";
import { nextBreakpoint, traceLanguages } from "../debugger/replay";
import { themeStyle, workbenchTheme } from "../theme/themes";
import {
  type DebugStep,
  type ExecutionResult,
  type Language,
  languageKeys,
  languages,
  type ProblemScope,
  type PublicProblem,
  type SubmissionResult,
  type ThemeConfig,
} from "../types/workbench";
import { ConsoleTabs, type ConsoleTab } from "./ConsoleTabs";
import { ProblemStatement } from "./ProblemStatement";
import { WorkbenchLayout } from "./WorkbenchLayout";
import type { CodingRun } from "@/lib/courses/coding";

const CodeEditor = dynamic(() => import("./CodeEditor").then((module) => module.CodeEditor), {
  ssr: false,
  loading: () => (
    <p className="cw-empty" role="status">
      Loading editor…
    </p>
  ),
});

function subscribeTheme(change: () => void) {
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "The workbench could not complete this request.");
  return body;
}

export function CodeWorkbench({
  problemId,
  problem,
  theme,
  customTheme,
  scope,
  allowed = true,
  configure,
}: {
  problemId: string;
  problem?: PublicProblem;
  theme?: ThemeConfig;
  customTheme?: ThemeConfig;
  scope?: ProblemScope;
  allowed?: boolean;
  configure?: () => void;
}) {
  const [remote, setRemote] = useState<PublicProblem>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (problem) return;
    const controller = new AbortController();
    json<{ problem: PublicProblem }>(
      `/api/workbench/problems?id=${encodeURIComponent(problemId)}`,
      { signal: controller.signal },
    )
      .then((response) => setRemote(response.problem))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [problemId, problem]);

  const data = problem ?? remote;
  if (!data) return <p role={error ? "alert" : "status"}>{error || "Loading problem…"}</p>;
  const overrides = customTheme
    ? {
        ...theme,
        ...customTheme,
        tokens: { ...theme?.tokens, ...customTheme.tokens },
        syntax: { ...theme?.syntax, ...customTheme.syntax },
      }
    : theme;
  return (
    <Workbench
      key={data.id}
      problem={data}
      scope={scope}
      theme={overrides}
      allowed={allowed}
      configure={configure}
    />
  );
}

function Workbench({
  problem,
  theme,
  scope,
  allowed,
  configure,
}: {
  problem: PublicProblem;
  theme?: ThemeConfig;
  scope?: ProblemScope;
  allowed: boolean;
  configure?: () => void;
}) {
  const supported = languageKeys.filter((language) => problem.starters[language] !== undefined);
  const [language, setLanguage] = useState<Language>(
    problem.defaultLanguage ?? supported[0] ?? "javascript",
  );
  const [sources, setSources] = useState(problem.starters);
  const [stdin, setStdin] = useState(problem.cases[0]?.input ?? "");
  const [collapsed, setCollapsed] = useState(false);
  const [fontSize, setFontSize] = useState(14);
  const [tab, setTab] = useState<ConsoleTab>("Input");
  const [result, setResult] = useState<ExecutionResult>();
  const [submission, setSubmission] = useState<SubmissionResult>();
  const [jump, setJump] = useState<{ line: number }>();
  const [debug, setDebug] = useState<DebugStep[]>();
  const [step, setStep] = useState(0);
  const [traceTruncated, setTraceTruncated] = useState(false);
  const [breakpoints, setBreakpoints] = useState<Partial<Record<Language, number[]>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [runs, setRuns] = useState<CodingRun[]>([]);
  const [selectedJob, setSelectedJob] = useState<string>();
  const [hint, setHint] = useState("");
  const restoreLastRun = useRef(true);
  const dark = useSyncExternalStore(
    subscribeTheme,
    () => document.documentElement.dataset.theme !== "light",
    () => true,
  );
  const selectedTheme = useMemo(
    () => workbenchTheme(dark ? "dark-modern" : "light-clean", theme),
    [dark, theme],
  );
  const code = sources[language] ?? "";
  const languageBreakpoints = breakpoints[language] ?? [];
  const current = runs.find(({ id }) => id === selectedJob) ?? runs[0];
  const initial = runs.find((run) => run.firstSubmission);
  const pending = runs.some((run) => run.verdict === "pending");
  const course = scope?.course;
  const level = scope?.level;

  const update = useCallback(
    (code: string) => {
      restoreLastRun.current = false;
      setSources((current) => ({ ...current, [language]: code }));
      setDebug(undefined);
      setTab((current) => (current === "Debug" ? "Input" : current));
    },
    [language],
  );

  useEffect(() => {
    if (!course || !level || !allowed) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const query = new URLSearchParams({ problemId: problem.id, course, level });
    async function read() {
      try {
        const response = await json<{ runs: CodingRun[] }>(`/api/workbench/submit?${query}`);
        if (!active) return;
        setRuns(response.runs);
        const last = response.runs[0];
        if (last && restoreLastRun.current) {
          restoreLastRun.current = false;
          const savedLanguage =
            languageKeys.find((item) => languages[item].judgeId === last.languageId) ??
            problem.defaultLanguage ?? "javascript";
          setLanguage(savedLanguage);
          setSources((previous) => ({ ...previous, [savedLanguage]: last.code }));
          setTab("Test Cases");
        }
        if (response.runs.some((run) => run.verdict === "pending")) timer = setTimeout(read, 900);
      } catch {
        if (!active) return;
        if (pending) timer = setTimeout(read, 1500);
      }
    }
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [course, level, allowed, problem.id, problem.defaultLanguage, pending]);

  async function perform(operation: "run" | "debug" | "submit", mode?: "samples") {
    if (!allowed || busy || pending) return;
    restoreLastRun.current = false;
    setError("");
    if (!code.trim()) {
      setError("Enter code first.");
      return;
    }
    setBusy(true);
    try {
      const response = await json<{
        execution?: ExecutionResult;
        submission?: SubmissionResult;
        steps?: DebugStep[];
        job?: CodingRun;
        truncated?: boolean;
        stdout?: string;
        passed?: number;
      }>(`/api/workbench/${operation}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId: problem.id,
          scope,
          languageId: languages[language].judgeId,
          sourceCode: code,
          stdin,
          mode,
        }),
      });
      if (response.job) {
        const job = response.job;
        setRuns((previous) => [job, ...previous.filter(({ id }) => id !== job.id)]);
        setSelectedJob(job.id);
        setTab("Test Cases");
      }
      const execution =
        response.execution ??
        (typeof response.stdout === "string" ? (response as ExecutionResult) : undefined);
      if (execution) {
        setResult(execution);
        setTab(execution.stderr || execution.compileOutput ? "Errors" : "Output");
      }
      if (response.steps?.length) {
        setDebug(response.steps);
        setTraceTruncated(response.truncated === true);
        setStep(0);
        setTab("Debug");
      }
      const aggregate =
        response.submission ??
        (typeof response.passed === "number" ? (response as SubmissionResult) : undefined);
      if (aggregate) {
        setSubmission(aggregate);
        setTab("Test Cases");
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "This request failed.");
    } finally {
      setBusy(false);
    }
  }

  const resultForJob = current?.testResult;
  const statusText =
    current?.verdict === "pending"
      ? "Pending"
      : current?.verdict === "wrong_answer"
        ? "Wrong answer"
        : current?.verdict === "time_limit"
          ? "Time limit"
          : undefined;
  const changeLanguage = (next: Language) => {
    restoreLastRun.current = false;
    setLanguage(next);
    setDebug(undefined);
    setTab("Input");
  };

  return (
    <section
      className="code-workbench"
      style={themeStyle(selectedTheme)}
      aria-label="Coding workbench"
    >
      <header className="cw-toolbar">
        <label>
          Language
          <select
            value={language}
            disabled={busy || pending}
            onChange={(event) => changeLanguage(event.target.value as Language)}
          >
            {languageKeys.map((item) => (
              <option disabled={!supported.includes(item)} key={item} value={item}>
                {languages[item].label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!allowed || busy || pending}
          onClick={() => void perform("run")}
        >
          <Play size={15} aria-hidden />
          Run
        </button>
        {scope && (
          <button
            type="button"
            disabled={!allowed || busy || pending}
            onClick={() => void perform("submit", "samples")}
          >
            Run samples
          </button>
        )}
        <button
          type="button"
          disabled={
            !allowed ||
            busy ||
            pending ||
            !traceLanguages.some((item) => item === language)
          }
          onClick={() => void perform("debug")}
          title="Python trace replay"
        >
          <Bug size={15} aria-hidden />
          Debug
        </button>
        <button
          type="button"
          className="cw-primary"
          disabled={!allowed || busy || pending}
          onClick={() => void perform("submit")}
        >
          <Send size={15} aria-hidden />
          Submit
        </button>
        <button type="button" aria-pressed={collapsed} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? (
            <PanelLeftOpen size={16} aria-hidden />
          ) : (
            <PanelLeftClose size={16} aria-hidden />
          )}
          {collapsed ? "Show question" : "Hide question"}
        </button>
        {configure && (
          <button type="button" onClick={configure}>
            <Settings size={15} aria-hidden />
            Configure Question
          </button>
        )}
      </header>
      {error && (
        <p className="cw-error" role="alert">
          {error}
        </p>
      )}
      {debug && (
        <nav aria-label="Debug controls" className="cw-debug-bar">
          <button
            type="button"
            onClick={() => setStep(nextBreakpoint(debug, step, languageBreakpoints))}
          >
            Continue
          </button>
          <button
            type="button"
            disabled={step >= debug.length - 1}
            onClick={() => setStep(step + 1)}
          >
            Step forward
          </button>
          <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Step back
          </button>
          <button type="button" onClick={() => setStep(0)}>
            Restart
          </button>
          <button
            type="button"
            onClick={() => {
              setDebug(undefined);
              setTab("Output");
            }}
          >
            Stop
          </button>
          {traceTruncated && <small>The trace reached its recording limit.</small>}
        </nav>
      )}
      <WorkbenchLayout
        collapsed={collapsed}
        problem={
          <ProblemStatement
            problem={problem}
            pickSample={(index) => {
              setStdin(problem.cases[index].input);
              setTab("Input");
            }}
          />
        }
        editor={
          <section className="cw-pane cw-editor" aria-label="Code">
            <div className="cw-editor-toolbar">
              <strong className="cw-pane-label">
                <Code size={16} aria-hidden />
                Code
              </strong>
              <label>
                Font size
                <input
                  type="number"
                  min={10}
                  max={26}
                  value={fontSize}
                  onChange={(event) =>
                    setFontSize(Math.min(26, Math.max(10, Number(event.target.value) || 14)))
                  }
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => update(problem.starters[language] ?? "")}
              >
                Reset starter
              </button>
            </div>
            <div className="cw-editor-body">
              <CodeEditor
                code={code}
                onChange={update}
                language={language}
                theme={selectedTheme}
                fontSize={fontSize}
                breakpoints={languageBreakpoints}
                toggleBreakpoint={(line) =>
                  setBreakpoints((current) => {
                    const list = current[language] ?? [];
                    return {
                      ...current,
                      [language]: list.includes(line)
                        ? list.filter((item) => item !== line)
                        : [...list, line],
                    };
                  })
                }
                readOnly={false}
                activeLine={debug?.[step]?.line}
                jumpLine={jump}
                run={() => void perform("run")}
                submit={() => void perform("submit")}
              />
            </div>
          </section>
        }
        consolePanel={
          <ConsoleTabs
            tab={tab}
            select={setTab}
            stdin={stdin}
            setStdin={setStdin}
            samples={problem.cases}
            result={result}
            submission={resultForJob ?? submission}
            debug={debug?.[step]}
            stepIndex={step}
            jump={(line) => setJump({ line })}
          >
            {busy && <p role="status">Sending to judge…</p>}
            {current && (
              <div role="status" className="cw-job">
                {statusText ??
                  (current.verdict === "accepted"
                    ? "Accepted"
                    : current.verdict.replaceAll("_", " "))}
                {current.verdict !== "pending" && current.mode === "submit" && (
                  <p>
                    {current.firstSubmission
                      ? `${current.xpEarned} XP eligible from this first submission`
                      : "Practice attempt · 0 XP"}
                  </p>
                )}
                {current.sampleResults?.map((item, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: Sample results follow the fixed order of the submitted cases.
                  <p key={`${index}-${item.output}`}>
                    Sample {index + 1} ·{" "}
                    {item.verdict === "accepted" ? "Accepted" : item.verdict.replaceAll("_", " ")}
                  </p>
                ))}
              </div>
            )}
          </ConsoleTabs>
        }
      />
      {scope && allowed && problem.hasHint && (
        <footer className="cw-toolbar">
          <button
            type="button"
            className="cw-hint"
            disabled={busy || pending}
            onClick={async () => {
              try {
                const { revealAssessmentHint } = await import("@/lib/courses/actions");
                const text = await revealAssessmentHint(scope.course, scope.level, problem.id, problem.id);
                if (text) setHint(text);
                else setError("This problem has no hint to show.");
              } catch {
                setError("Could not load the hint.");
              }
            }}
          >
            Show hint
          </button>
          {!initial && !!problem.hintXpCost && (
            <small>−{problem.hintXpCost} XP on the first accepted submission</small>
          )}
          {hint && <p className="question-hint-body">{hint}</p>}
        </footer>
      )}
    </section>
  );
}
