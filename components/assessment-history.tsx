"use client";

import { useEffect, useState, useTransition } from "react";
import { listPublishedAttempts } from "@/lib/courses/actions";
import type { AssessmentAttempt, StudentAssessmentContent } from "@/lib/courses/content";
import { Button } from "./ui";

const verdictLabels = {
  correct: "Correct",
  incorrect: "Incorrect",
  unanswered: "Unanswered",
  submitted: "Written response saved",
};

export function AssessmentHistory({
  slug,
  levelId,
  activityId,
  latestAttemptId,
  questions,
}: {
  slug: string;
  levelId: string;
  activityId: string;
  latestAttemptId: string | null;
  questions: StudentAssessmentContent["questions"];
}) {
  const [open, setOpen] = useState(false);
  const [attempts, setAttempts] = useState<AssessmentAttempt[]>([]);
  const [loadedFor, setLoadedFor] = useState<string>();
  const [error, setError] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [retry, setRetry] = useState(0);
  const [pending, startTransition] = useTransition();
  const requestKey = `${latestAttemptId ?? "initial"}:${retry}`;
  const loading = loadedFor !== requestKey;

  useEffect(() => {
    if (!open) return;
    let active = true;
    listPublishedAttempts(slug, levelId, activityId)
      .then((rows) => {
        if (!active) return;
        setAttempts(rows ?? []);
        setHasOlder(rows?.length === 10);
        setError(rows === null);
        setLoadedFor(requestKey);
      })
      .catch(() => {
        if (!active) return;
        setError(true);
        setLoadedFor(requestKey);
      });
    return () => {
      active = false;
    };
  }, [slug, levelId, activityId, open, requestKey]);

  function loadOlder() {
    const before = attempts.at(-1)?.id;
    if (!before) return;
    startTransition(async () => {
      try {
        const rows = await listPublishedAttempts(slug, levelId, activityId, before);
        if (!rows) {
          setError(true);
          return;
        }
        setAttempts((current) => (current.at(-1)?.id === before ? [...current, ...rows] : current));
        setHasOlder(rows.length === 10);
        setError(false);
      } catch {
        setError(true);
      }
    });
  }

  return (
    <details
      className="panel attempt-history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Attempt history</summary>
      {open && (
        <div className="attempt-history-content">
          {loading ? (
            <p role="status">Loading attempts…</p>
          ) : (
            <>
              {error && (
                <div>
                  <p role="alert">Could not load your attempts.</p>
                  <Button variant="secondary" onClick={() => setRetry((current) => current + 1)}>
                    Try again
                  </Button>
                </div>
              )}
              {!error && attempts.length === 0 && <p>Your submitted attempts will appear here.</p>}
              {attempts.length > 0 && (
                <ol className="attempt-history-list">
                  {attempts.map(({ id, submittedAt, grade }) => (
                    <li key={id}>
                      <details className="attempt-record">
                        <summary>
                          <strong>
                            {grade.autoEarnedPoints} / {grade.autoPossiblePoints} auto-graded
                          </strong>
                          <time dateTime={submittedAt}>
                            {new Date(submittedAt).toLocaleString()}
                          </time>
                        </summary>
                        <ol className="attempt-feedback">
                          {grade.results.map((result, index) => (
                            <li key={result.questionId}>
                              <strong>{questions[index]?.prompt || `Question ${index + 1}`}</strong>
                              <div className={result.status === "correct" ? "option-correct" : result.status === "incorrect" ? "option-incorrect" : undefined}>
                                {result.status === "correct" && "✓ "}
                                {result.status === "incorrect" && "✕ "}
                                {verdictLabels[result.status]}
                              </div>
                              {result.explanation && <p>{result.explanation}</p>}
                              {result.partFeedback && (
                                <ol className="assessment-part-feedback">
                                  {result.partFeedback.map((part, position) => (
                                    // biome-ignore lint/suspicious/noArrayIndexKey: Feedback has the fixed order of the submitted parts.
                                    <li key={position} className={part.correct ? "option-correct" : "option-incorrect"}>
                                      {questions[index]?.matchPrompts?.[position]?.text ?? `Blank ${position + 1}`} · {part.correct ? "✓ Correct" : `✕ Expected ${part.expected}`}
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </li>
                          ))}
                        </ol>
                      </details>
                    </li>
                  ))}
                </ol>
              )}
              {hasOlder && (
                <Button variant="secondary" disabled={pending} onClick={loadOlder}>
                  {pending ? "Loading…" : "Load older attempts"}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </details>
  );
}
