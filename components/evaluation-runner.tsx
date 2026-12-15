"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  StudentAssessmentContent,
  StudentAssessmentQuestion,
  SubmittedAnswers,
} from "@/lib/courses/content";
import {
  evaluationHistory,
  evaluationSamples,
  revealEvaluationHint,
  saveEvaluation,
  startEvaluation,
} from "@/lib/courses/evaluation-actions";
import type { EvaluationAttempt, StudentEvaluation } from "@/lib/courses/evaluation";
import { Button, Status } from "./ui";

function QuestionInput({
  question,
  value,
  update,
}: {
  question: StudentAssessmentQuestion;
  value: string | string[] | undefined;
  update: (next: string | string[]) => void;
}) {
  const parts = Array.isArray(value) ? value : [];
  function setPart(position: number, count: number, valueAtPosition: string) {
    update(
      Array.from({ length: count }, (_, index) =>
        index === position ? valueAtPosition : (parts[index] ?? ""),
      ),
    );
  }
  if (question.type === "multiple_choice" || question.type === "multiple_select") {
    const multi = question.type === "multiple_select";
    return (
      <div className="question-options">
        {question.options?.map((option) => (
          <label className="option-choice" key={option.id}>
            <input
              type={multi ? "checkbox" : "radio"}
              name={`question-${question.id}`}
              checked={multi ? parts.includes(option.id) : value === option.id}
              onChange={() =>
                update(
                  !multi
                    ? option.id
                    : parts.includes(option.id)
                      ? parts.filter((id) => id !== option.id)
                      : [...parts, option.id],
                )
              }
            />
            {option.text}
          </label>
        ))}
      </div>
    );
  }
  if (question.type === "matching")
    return (
      <div className="workflow-panel">
        {question.matchPrompts?.map((prompt, index, prompts) => (
          <label className="field" key={prompt.id}>
            {prompt.text}
            <select
              className="input"
              value={parts[index] ?? ""}
              onChange={(event) => setPart(index, prompts.length, event.target.value)}
            >
              <option value="">Choose a match</option>
              {question.matchChoices?.map(({ id, text }) => (
                <option
                  key={id}
                  value={id}
                  disabled={parts.some((chosen, other) => chosen === id && other !== index)}
                >
                  {text}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    );
  if (question.type === "fill_in_the_blanks") {
    const count = question.blankCount ?? 0;
    return (
      <div className="workflow-panel">
        {Array.from({ length: count }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Each blank is tied to its position.
          <label className="field" key={index}>
            Blank {index + 1}
            <input
              className="input"
              maxLength={400}
              value={parts[index] ?? ""}
              onChange={(event) => setPart(index, count, event.target.value)}
            />
          </label>
        ))}
      </div>
    );
  }
  return (
    <label className="field">
      Your answer
      <input
        className="input"
        maxLength={400}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => update(event.target.value)}
      />
    </label>
  );
}

const states = {
  working: "In progress",
  grading: "Waiting for grading",
  passed: "Passed",
  failed: "Below the pass mark",
  unavailable: "Grader unavailable",
};

export function EvaluationRunner({
  slug,
  level,
  activity,
  enrolled,
  config,
  assessment,
  timed,
  cycle = 1,
}: {
  slug: string;
  level: string;
  activity: string;
  enrolled: boolean;
  config: StudentEvaluation;
  assessment?: StudentAssessmentContent;
  timed: boolean;
  cycle?: number;
}) {
  const router = useRouter();
  const [attempts, setAttempts] = useState<EvaluationAttempt[]>();
  const [answers, setAnswers] = useState<SubmittedAnswers>({});
  const [code, setCode] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [hints, setHints] = useState<Record<string, string>>({});
  const [seconds, setSeconds] = useState<number>();
  const latest = attempts?.find((attempt) => attempt.cycle === cycle);
  const latestId = latest?.id;
  const state = latest?.state;
  const deadline = latest?.deadline;
  const serverNow = latest?.serverNow;
  const working = state === "working";
  const loaded = useRef<string | null>(null);
  const startId = useRef<string | null>(null);
  const expired = seconds !== undefined && seconds <= 0;
  const waitingForSample = Object.values(latest?.sampleResults ?? {}).some(
    ({ verdict }) => verdict === "pending",
  );
  const [queuedTask, setQueuedTask] = useState<string>();
  const polling =
    state === "grading" || waitingForSample || Boolean(queuedTask) || (working && expired);

  useEffect(() => {
    if (!enrolled) return;
    let active = true;
    evaluationHistory(slug, level, activity).then((rows) => {
      if (!active) return;
      if (rows) setAttempts(rows);
      else setMessage("Could not load attempts. Reopen the activity to try again.");
    });
    return () => {
      active = false;
    };
  }, [slug, level, activity, enrolled]);

  useEffect(() => {
    if (!latest || latest.id === loaded.current) return;
    loaded.current = latest.id;
    setHints({});
    setAnswers(latest.answers);
    setCode(
      Object.fromEntries(
        config.coding.map(({ id, coding }) => [id, latest.code[id] ?? coding.starter]),
      ),
    );
    setDirty(false);
  }, [latest, config.coding]);

  useEffect(() => {
    if (!working || !deadline || !serverNow) return;
    const end = performance.now() + Math.max(0, Date.parse(deadline) - Date.parse(serverNow));
    const tick = () => setSeconds(Math.max(0, Math.ceil((end - performance.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [working, deadline, serverNow]);

  useEffect(() => {
    if (!polling) return;
    let active = true;
    const timer = window.setInterval(() => {
      evaluationHistory(slug, level, activity).then((rows) => {
        if (!active || !rows?.length) return;
        const current = rows.find((row) => row.cycle === cycle);
        if (queuedTask && current?.sampleResults?.[queuedTask]) setQueuedTask(undefined);
        if (current?.state !== state) router.refresh();
        setAttempts(rows);
      });
    }, 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activity, cycle, level, polling, queuedTask, router, slug, state]);

  useEffect(() => {
    if (!working || !latestId || !dirty || busy || expired || !latest) return;
    const timer = window.setTimeout(() => {
      setBusy(true);
      saveEvaluation(slug, latestId, latest.revision, answers, code, false).then((result) => {
        if (result.attempt) {
          setAttempts((rows) => [result.attempt, ...(rows?.slice(1) ?? [])]);
          setDirty(false);
          setMessage("Saved.");
        } else {
          setDirty(false);
          setMessage(result.error ?? "Could not save.");
        }
        setBusy(false);
      });
    }, 550);
    return () => window.clearTimeout(timer);
  }, [answers, busy, code, dirty, expired, latest, latestId, slug, working]);

  async function start() {
    setBusy(true);
    setMessage("");
    startId.current ??= crypto.randomUUID();
    const result = await startEvaluation(slug, level, activity, startId.current);
    if (result.attempt) {
      const attempt = result.attempt;
      startId.current = null;
      setSeconds(undefined);
      setAttempts((rows) => [attempt, ...(rows?.filter(({ id }) => id !== attempt.id) ?? [])]);
    } else setMessage(result.error ?? "Could not start.");
    setBusy(false);
  }

  async function submit() {
    if (!latest) return;
    if (
      assessment?.questions.some((question) => {
        const answer = answers[question.id];
        const count = question.blankCount ?? question.matchPrompts?.length;
        return Array.isArray(answer)
          ? !answer.length ||
              (count !== undefined && answer.length !== count) ||
              answer.some((part) => !part.trim())
          : !answer?.trim();
      }) ||
      config.coding.some(({ id }) => !code[id]?.trim())
    ) {
      setMessage("Complete every quiz and coding question before submitting.");
      return;
    }
    setBusy(true);
    const result = await saveEvaluation(slug, latest.id, latest.revision, answers, code, true);
    if (result.attempt) {
      const attempt = result.attempt;
      setAttempts((rows) => [attempt, ...(rows?.slice(1) ?? [])]);
      setDirty(false);
      setMessage("Attempt submitted.");
      router.refresh();
    } else setMessage(result.error ?? "Could not submit.");
    setBusy(false);
  }

  async function hint(id: string, kind: "quiz" | "coding") {
    if (!latest) return;
    const text = await revealEvaluationHint(latest.id, id, kind);
    if (text) setHints((previous) => ({ ...previous, [`${kind}:${id}`]: text }));
    else setMessage("Hint unavailable.");
  }

  function hintControl(id: string, kind: "quiz" | "coding", cost: number) {
    const text = hints[`${kind}:${id}`];
    return text ? (
      <p className="workflow-text assessment-hint-text">{text}</p>
    ) : (
      <Button variant="secondary" className="assessment-hint-button" onClick={() => hint(id, kind)}>
        Reveal hint · {cost} XP
      </Button>
    );
  }

  async function samples(id: string) {
    if (!latest || !code[id]?.trim()) return;
    setQueuedTask(id);
    if (!(await evaluationSamples(latest.id, id, code[id]))) {
      setQueuedTask(undefined);
      setMessage("Could not queue the samples.");
    }
  }

  return (
    <section className="workflow-panel" aria-label={timed ? "Timed test" : "Graded assignment"}>
      <p>
        Pass mark {config.passPercent}% · {config.xp} XP on an eligible pass
        {timed && ` · ${config.durationMinutes} minutes · ${config.attemptLimit} attempts`}
      </p>
      {assessment?.instructions && <p className="workflow-text">{assessment.instructions}</p>}
      {!enrolled && <p>Enrolled students can start an attempt after publication.</p>}
      {enrolled && attempts && !working && state !== "grading" && (
        <Button disabled={busy} onClick={start}>
          {latest ? "New attempt" : timed ? "Start test" : "Start assignment"}
        </Button>
      )}
      {working && (
        <>
          {timed && (
            <p>
              <strong>
                {expired
                  ? "Time expired. Submitting saved work."
                  : seconds !== undefined
                    ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} remaining`
                    : "Loading deadline…"}
              </strong>
            </p>
          )}
          <fieldset className="workflow-panel" disabled={busy || expired}>
            <legend>Questions</legend>
            {assessment?.questions.map((question) => (
              <fieldset className="panel workflow-panel" key={question.id}>
                <legend>
                  {question.prompt} · {question.points} points
                </legend>
                <QuestionInput
                  question={question}
                  value={answers[question.id]}
                  update={(value) => {
                    setAnswers((previous) => ({ ...previous, [question.id]: value }));
                    setDirty(true);
                  }}
                />
                {question.hasHint && hintControl(question.id, "quiz", question.hintXpCost ?? 1)}
              </fieldset>
            ))}
            {config.coding.map((task) => (
              <section className="panel workflow-panel" key={task.id}>
                <h3>
                  {task.title} · {task.points} points
                </h3>
                <p className="workflow-text">{task.coding.statement}</p>
                {task.coding.constraints && (
                  <p className="workflow-text">{task.coding.constraints}</p>
                )}
                {config.sampleRuns &&
                  task.coding.samples.map((sample, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: Samples are identified by position.
                    <details key={index}>
                      <summary>Sample {index + 1}</summary>
                      <pre>{sample.input}</pre>
                      <pre>{sample.output}</pre>
                    </details>
                  ))}
                <label className="field">
                  JavaScript solution
                  <textarea
                    className="input coding-text"
                    rows={9}
                    maxLength={12000}
                    spellCheck={false}
                    value={code[task.id] ?? ""}
                    onChange={(event) => {
                      setCode((previous) => ({ ...previous, [task.id]: event.target.value }));
                      setDirty(true);
                    }}
                  />
                </label>
                {task.coding.hasHint && hintControl(task.id, "coding", task.coding.hintXpCost)}
                {config.sampleRuns && (
                  <>
                    <Button
                      variant="secondary"
                      disabled={Boolean(queuedTask)}
                      onClick={() => samples(task.id)}
                    >
                      Run samples
                    </Button>
                    {latest?.sampleResults?.[task.id] && (
                      <div role="status">
                        <p>{latest.sampleResults[task.id].verdict}</p>
                        {latest.sampleResults[task.id].cases?.map((item, index) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: Results follow sample positions.
                          <pre key={index}>{item.output}</pre>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </section>
            ))}
            <Button onClick={submit}>{timed ? "Submit test" : "Submit assignment"}</Button>
          </fieldset>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {(!timed || !working) &&
        attempts
          ?.filter(({ state }) => state !== "working")
          .map((attempt) => (
            <details className="panel" key={attempt.id} open={attempt.id === latestId}>
              <summary>
                <Status
                  tone={
                    attempt.state === "passed"
                      ? "success"
                      : attempt.state === "grading"
                        ? "pending"
                        : "error"
                  }
                >
                  {states[attempt.state]}
                  {attempt.cycle !== cycle && ` · Milestone attempt ${attempt.cycle}`}
                  {attempt.score !== undefined && ` · ${attempt.score}/${attempt.possible}`}
                </Status>
              </summary>
              <p>{attempt.xp} XP earned</p>
              {attempt.grade?.results.map((result) => (
                <p key={result.questionId}>
                  {assessment?.questions.find(({ id }) => id === result.questionId)?.prompt} ·{" "}
                  <Status tone={result.status === "correct" ? "success" : "error"}>
                    {result.status}
                  </Status>
                  {result.explanation && ` · ${result.explanation}`}
                </p>
              ))}
              {Object.entries(attempt.codingResults ?? {}).map(([id, result]) => (
                <p key={id}>
                  {config.coding.find((task) => task.id === id)?.title} ·{" "}
                  <Status tone={result === "accepted" ? "success" : "error"}>{result}</Status>
                </p>
              ))}
            </details>
          ))}
    </section>
  );
}
