"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import {
  gradePublishedActivity,
  loadInitialAssessment,
  revealAssessmentHint,
} from "@/lib/courses/actions";
import {
  type AssessmentContent,
  type AssessmentGradeResult,
  gradeAssessmentLocally,
  questionTypeLabels,
  type StudentAssessmentContent,
  type SubmittedAnswers,
} from "@/lib/courses/content";
import { AssessmentHistory } from "./assessment-history";
import { MarkdownContent } from "./lesson-renderer";
import { Button, Status } from "./ui";

type AssessmentRunnerProps = {
  assessment: StudentAssessmentContent;
  /** When provided, grades locally against the teacher's unsaved draft (Preview as student). */
  previewDraft?: AssessmentContent;
  /** Published grading context for enrolled students / published course view. */
  gradingContext?: {
    slug: string;
    levelId: string;
    activityId: string;
    trackAttempts: boolean;
  };
};

export function AssessmentRunner({
  assessment,
  previewDraft,
  gradingContext,
}: AssessmentRunnerProps) {
  const [answers, setAnswers] = useState<SubmittedAnswers>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [hintText, setHintText] = useState<Record<string, string>>({});
  const [revealingHint, setRevealingHint] = useState(false);
  const [initial, setInitial] = useState<{
    answers: SubmittedAnswers;
    grade: AssessmentGradeResult;
  } | null>(null);
  const [initialLoading, setInitialLoading] = useState(Boolean(gradingContext?.trackAttempts));
  const [revising, setRevising] = useState(false);
  const [grade, setGrade] = useState<AssessmentGradeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [latestAttemptId, setLatestAttemptId] = useState<string | null>(null);
  const attemptRequest = useRef<string | null>(null);

  const { slug, levelId, activityId, trackAttempts } = gradingContext ?? {};

  useEffect(() => {
    if (!trackAttempts || !slug || !levelId || !activityId) return;
    let active = true;
    loadInitialAssessment(slug, levelId, activityId)
      .then((result) => {
        if (!active || !result) return;
        setInitial(result);
        setAnswers(result.answers);
        setGrade(result.grade);
      })
      .catch(() => {
        if (active) setError("The initial test could not be loaded. Reload to try again.");
      })
      .finally(() => {
        if (active) setInitialLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, levelId, activityId, trackAttempts]);

  async function toggleHint(questionId: string) {
    if (revealedHints[questionId]) {
      setRevealedHints((current) => ({ ...current, [questionId]: false }));
      return;
    }
    setRevealingHint(true);
    try {
      const text =
        hintText[questionId] ??
        previewDraft?.questions.find(({ id }) => id === questionId)?.hint ??
        (slug && levelId && activityId
          ? await revealAssessmentHint(slug, levelId, activityId, questionId)
          : null);
      if (!text) throw new Error("Hint unavailable");
      setHintText((current) => ({ ...current, [questionId]: text }));
      setRevealedHints((current) => ({ ...current, [questionId]: true }));
    } catch {
      setError("The hint could not be loaded. Try again.");
    } finally {
      setRevealingHint(false);
    }
  }

  function reviseInitial() {
    if (!initial) return;
    attemptRequest.current = null;
    setAnswers(initial.answers);
    setGrade(initial.grade);
    setRevising(true);
    setError(null);
  }

  const totalPoints = assessment.questions.reduce((sum, q) => sum + Math.max(0, q.points), 0);

  const toggleMultiChoice = (questionId: string, optionId: string) => {
    attemptRequest.current = null;
    setAnswers((prev) => {
      const current = Array.isArray(prev[questionId]) ? prev[questionId] : [];
      const next = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
      return { ...prev, [questionId]: next };
    });
    setGrade(null);
  };

  const setSingleAnswer = (questionId: string, value: string) => {
    attemptRequest.current = null;
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    setGrade(null);
  };

  function setPartAnswer(questionId: string, index: number, count: number, value: string) {
    attemptRequest.current = null;
    setAnswers((previous) => {
      const current = previous[questionId];
      const parts = Array.from({ length: count }, (_, position) =>
        position === index ? value : (Array.isArray(current) ? current[position] : "") ?? "",
      );
      return { ...previous, [questionId]: parts };
    });
    setGrade(null);
  }

  const handleCheck = () => {
    if (revealingHint) return;
    setError(null);
    if (
      assessment.questions.some(({ id, blankCount, matchPrompts }) => {
        const answer = answers[id];
        const requiredParts = blankCount ?? matchPrompts?.length;
        if (requiredParts !== undefined) {
          return !Array.isArray(answer) || answer.length !== requiredParts || answer.some((part) => !part.trim());
        }
        return Array.isArray(answer) ? answer.length === 0 : !answer?.trim();
      })
    ) {
      setError("Answer every question before submitting.");
      return;
    }
    if (previewDraft) {
      const result = gradeAssessmentLocally(previewDraft, answers);
      result.xpEligible = initial === null;
      result.xpEarned = result.xpEligible
        ? result.results.reduce((xp, item, index) => {
            const question = previewDraft.questions[index];
            const cost = hintText[item.questionId]
              ? Math.min(item.earnedPoints, question.points, question.hintXpCost ?? 1)
              : 0;
            item.hintXpDeduction = cost;
            return xp + item.earnedPoints - cost;
          }, 0)
        : 0;
      setGrade(result);
      setRevising(false);
      setInitial((current) => current ?? { answers, grade: result });
      return;
    }
    if (!gradingContext) return;
    const attemptId = attemptRequest.current ?? crypto.randomUUID();
    attemptRequest.current = attemptId;
    startTransition(async () => {
      try {
        const response = await gradePublishedActivity(
          gradingContext.slug,
          gradingContext.levelId,
          gradingContext.activityId,
          answers,
          attemptId,
        );
        if (response.kind === "error") {
          setError(response.message);
          return;
        }
        setGrade(response.grade);
        setRevising(false);
        setInitial((current) => current ?? { answers, grade: response.grade });
        if (response.attemptId) setLatestAttemptId(response.attemptId);
        attemptRequest.current = null;
      } catch {
        setError("Could not grade your answers right now. Try again.");
      }
    });
  };

  const handleReset = () => {
    attemptRequest.current = null;
    setAnswers({});
    setRevising(false);
    setRevealedHints({});
    setGrade(null);
    setError(null);
  };

  if (initialLoading) return <p role="status">Loading assessment…</p>;
  const readOnly = pending || (Boolean(grade) && !revising);
  const resultByQuestion = new Map(grade?.results.map((item) => [item.questionId, item]) ?? []);

  return (
    <div className="assessment-runner">
      {previewDraft && (
        <div className="preview-banner" role="status">
          <Status tone="pending">Student preview</Status>
          <p>
            Try the questions as a student before publishing. Published student views never include
            answer keys or teacher rubrics.
          </p>
        </div>
      )}

      {assessment.instructions?.trim() && (
        <div className="assessment-instructions panel">
          <MarkdownContent source={assessment.instructions} />
        </div>
      )}

      {assessment.questions.length === 0 ? (
        <p className="lesson-empty-note">No questions have been added to this activity yet.</p>
      ) : (
        <ol className="question-runner-list">
          {assessment.questions.map((question, index) => {
            const verdict = resultByQuestion.get(question.id);
            const currentAnswer = answers[question.id];
            const parts = Array.isArray(currentAnswer) ? currentAnswer : [];
            const showHint = Boolean(revealedHints[question.id]);
            const blankCount = question.blankCount ?? 0;
            const blankSegments = question.type === "fill_in_the_blanks" ? question.prompt.split("___") : [];
            const inlineBlanks = blankCount > 0 && blankSegments.length === blankCount + 1;
            const blankInput = (position: number) => (
              <input
                className="input assessment-blank"
                id={`blank-${question.id}-${position}`}
                aria-label={`Blank ${position + 1}`}
                maxLength={400}
                value={parts[position] ?? ""}
                disabled={readOnly}
                onChange={(event) => setPartAnswer(question.id, position, blankCount, event.target.value)}
              />
            );

            return (
              <li key={question.id} className="panel question-runner-card">
                <div className="question-runner-head">
                  <div>
                    <span className="course-kicker">
                      Question {index + 1} · {questionTypeLabels[question.type]}
                    </span>
                    <h3 className="question-prompt">
                      {inlineBlanks ? "Complete the sentence" : question.prompt.trim() || "Untitled question"}
                    </h3>
                  </div>
                  <span className="question-points">
                    {question.points} {question.points === 1 ? "pt" : "pts"}
                  </span>
                </div>

                {question.type === "multiple_choice" && (
                  <fieldset className="question-options">
                    <legend className="visually-hidden">
                      Answer choices for question {index + 1}
                    </legend>
                    {(question.options ?? []).map((option) => (
                      <label key={option.id} className="option-choice">
                        <input
                          type="radio"
                          name={`q-${question.id}`}
                          value={option.id}
                          checked={currentAnswer === option.id}
                          disabled={readOnly}
                          onChange={() => setSingleAnswer(question.id, option.id)}
                        />
                        <span>
                          {option.text.trim() || "Untitled option"}
                          {verdict?.optionFeedback
                            ?.filter((item) => item.optionId === option.id)
                            .map((item) => (
                              <span
                                className={`option-review ${item.correct ? "option-correct" : "option-incorrect"}`}
                                key={item.optionId}
                              >
                                {item.correct ? "✓ Correct option" : "✕ Incorrect option"}
                                {item.explanation && <small>{item.explanation}</small>}
                              </span>
                            ))}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}

                {question.type === "multiple_select" && (
                  <fieldset className="question-options">
                    <legend className="visually-hidden">
                      Select all matching choices for question {index + 1}
                    </legend>
                    {(question.options ?? []).map((option) => {
                      const selected =
                        Array.isArray(currentAnswer) && currentAnswer.includes(option.id);
                      return (
                        <label key={option.id} className="option-choice">
                          <input
                            type="checkbox"
                            checked={selected}
                            disabled={readOnly}
                            onChange={() => toggleMultiChoice(question.id, option.id)}
                          />
                          <span>
                            {option.text.trim() || "Untitled option"}
                            {verdict?.optionFeedback
                              ?.filter((item) => item.optionId === option.id)
                              .map((item) => (
                                <span
                                  className={`option-review ${item.correct ? "option-correct" : "option-incorrect"}`}
                                  key={item.optionId}
                                >
                                  {item.correct ? "✓ Correct option" : "✕ Incorrect option"}
                                  {item.explanation && <small>{item.explanation}</small>}
                                </span>
                              ))}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}

                {question.type === "short_answer" && (
                  <div className="field">
                    <label htmlFor={`short-${question.id}`}>Your answer</label>
                    <input
                      id={`short-${question.id}`}
                      className="input"
                      type="text"
                      value={typeof currentAnswer === "string" ? currentAnswer : ""}
                      disabled={readOnly}
                      onChange={(event) => setSingleAnswer(question.id, event.target.value)}
                      placeholder="Type a short answer"
                    />
                  </div>
                )}

                {question.type === "written_response" && (
                  <div className="field">
                    <label htmlFor={`written-${question.id}`}>Your response</label>
                    <textarea
                      id={`written-${question.id}`}
                      className="input textarea-input"
                      rows={4}
                      value={typeof currentAnswer === "string" ? currentAnswer : ""}
                      disabled={readOnly}
                      onChange={(event) => setSingleAnswer(question.id, event.target.value)}
                      placeholder="Write your explanation or solution"
                    />
                  </div>
                )}

                {question.type === "fill_in_the_blanks" && (
                  inlineBlanks ? (
                    <p className="assessment-blank-sentence">
                      {blankSegments.map((segment, position) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: Each blank belongs to its exact position in the sentence.
                        <Fragment key={position}>
                          {segment}
                          {position < blankCount && blankInput(position)}
                        </Fragment>
                      ))}
                    </p>
                  ) : (
                    <div className="assessment-part-fields">
                      {Array.from({ length: blankCount }, (_, position) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: Each blank has a fixed numbered position.
                        <div className="field" key={position}>
                          <label htmlFor={`blank-${question.id}-${position}`}>Blank {position + 1}</label>
                          {blankInput(position)}
                        </div>
                      ))}
                    </div>
                  )
                )}

                {question.type === "matching" && (
                  <div className="assessment-part-fields">
                    {(question.matchPrompts ?? []).map((prompt, position, prompts) => (
                      <div className="assessment-match-row" key={prompt.id}>
                        <label htmlFor={`match-${question.id}-${prompt.id}`}>{prompt.text}</label>
                        <select id={`match-${question.id}-${prompt.id}`} className="input" value={parts[position] ?? ""} disabled={readOnly}
                          onChange={(event) => setPartAnswer(question.id, position, prompts.length, event.target.value)}>
                          <option value="">Choose a match</option>
                          {question.matchChoices?.map((choice) => (
                            <option key={choice.id} value={choice.id}
                              disabled={parts.some((selected, other) => other !== position && selected === choice.id)}>
                              {choice.text}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}

                {question.hasHint && (!grade || revising) && (
                  <div className="question-hint-wrap">
                    <Button
                      className="assessment-hint-button"
                      variant="secondary"
                      aria-expanded={showHint}
                      disabled={pending || revealingHint}
                      onClick={() => void toggleHint(question.id)}
                    >
                      {showHint ? "Hide hint" : "Show hint"}
                    </Button>
                    {!initial && !!question.hintXpCost && (
                      <small> −{question.hintXpCost} XP if this answer earns credit</small>
                    )}
                    {showHint && <p className="question-hint-body">{hintText[question.id]}</p>}
                  </div>
                )}

                {verdict && (
                  <div className="question-verdict" role="status">
                    {verdict.status === "correct" && (
                      <Status tone="success">
                        Correct ({verdict.earnedPoints}/{verdict.possiblePoints})
                      </Status>
                    )}
                    {verdict.status === "incorrect" && (
                      <Status tone="error" icon="✕">
                        Incorrect ({verdict.earnedPoints}/{verdict.possiblePoints})
                      </Status>
                    )}
                    {verdict.status === "submitted" && (
                      <Status tone="pending">
                        {gradingContext?.trackAttempts
                          ? "Written response saved"
                          : "Written response entered"}
                      </Status>
                    )}
                    {verdict.status === "unanswered" && (
                      <Status tone="locked">No answer entered</Status>
                    )}
                    {!!verdict.hintXpDeduction && (
                      <small>Hint used · −{verdict.hintXpDeduction} XP</small>
                    )}
                    {verdict.explanation && (
                      <p className="question-explanation">{verdict.explanation}</p>
                    )}
                    {verdict.partFeedback && (
                      <ol className="assessment-part-feedback">
                        {verdict.partFeedback.map((part, position) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: Feedback follows the submitted part order.
                          <li key={position} className={part.correct ? "option-correct" : "option-incorrect"}>
                            {question.type === "matching" ? question.matchPrompts?.[position]?.text ?? `Item ${position + 1}` : `Blank ${position + 1}`} · {part.correct ? "✓ Correct" : `✕ Expected ${part.expected}`}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {error && (
        <p className="auth-feedback auth-error" role="alert">
          {error}
        </p>
      )}

      {assessment.questions.length > 0 && (
        <div className="assessment-runner-actions">
          {initial && grade && !revising && (
            <>
              <Button variant="secondary" onClick={reviseInitial} disabled={pending}>
                Revise
              </Button>
              <Button
                variant={grade ? "primary" : "secondary"}
                onClick={handleReset}
                disabled={pending}
              >
                Re-test
              </Button>
            </>
          )}
          {(!grade || revising) && (
            <Button onClick={handleCheck} disabled={pending || revealingHint}>
              {pending ? "Submitting…" : "Submit"}
            </Button>
          )}
          <span className="assessment-total-meta">
            Total: {totalPoints} {totalPoints === 1 ? "point" : "points"}
          </span>
        </div>
      )}

      {grade && (
        <div className="panel assessment-summary" role="status">
          <div className="assessment-summary-row">
            <strong>
              Auto-graded score: {grade.autoEarnedPoints} / {grade.autoPossiblePoints}
            </strong>
            {grade.xpEligible !== undefined && (
              <p>
                {grade.xpEligible
                  ? `${grade.xpEarned ?? 0} XP eligible from this first submission`
                  : "Practice attempt · 0 XP"}
              </p>
            )}
            {grade.hasWrittenResponse && (
              <Status tone="pending">Includes manually graded questions</Status>
            )}
          </div>
        </div>
      )}
      {gradingContext?.trackAttempts && (
        <AssessmentHistory
          {...gradingContext}
          latestAttemptId={latestAttemptId}
          questions={assessment.questions}
        />
      )}
    </div>
  );
}
