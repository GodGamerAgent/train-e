"use client";

import { useId, useState } from "react";
import {
  type AssessmentContent,
  type AssessmentQuestion,
  contentLimits,
  createMatchPair,
  createQuestion,
  type QuestionType,
  questionTypeLabels,
  stripAnswerKeys,
} from "@/lib/courses/content";
import { type Activity, activityKinds, isActivityKind, limits } from "@/lib/courses/outline";
import type { McpConnectionStatus } from "@/lib/mcp/connector";
import { AssessmentRunner } from "./assessment-runner";
import { McpConnectorPanel, McpStatusBadge } from "./mcp-connector-panel";
import { Button, TextField } from "./ui";

function shift<T>(items: T[], index: number, direction: number): T[] {
  const next = [...items];
  const target = index + direction;
  if (target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function convertQuestionType(
  question: AssessmentQuestion,
  nextType: QuestionType,
): AssessmentQuestion {
  if (question.type === nextType) return question;
  const fresh = createQuestion(nextType);
  return {
    ...fresh,
    id: question.id,
    prompt: question.prompt,
    points: question.points,
    hint: question.hint ?? "",
    hintXpCost: question.hintXpCost,
    explanation: question.explanation ?? "",
    ...(nextType === "multiple_choice" && question.options?.length
      ? {
          options: question.options,
          correctOptionIds: question.correctOptionIds?.slice(0, 1).length
            ? question.correctOptionIds.slice(0, 1)
            : [question.options[0].id],
        }
      : {}),
    ...(nextType === "multiple_select" && question.options?.length
      ? {
          options: question.options,
          correctOptionIds: question.correctOptionIds?.length
            ? question.correctOptionIds
            : [question.options[0].id],
        }
      : {}),
  };
}

function QuestionEditorCard({
  question,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  autoGrade,
}: {
  autoGrade: boolean;
  question: AssessmentQuestion;
  index: number;
  count: number;
  onChange: (next: AssessmentQuestion) => void;
  onMove: (direction: number) => void;
  onRemove: () => void;
}) {
  const idPrefix = useId();

  const updateOptionText = (optionId: string, text: string) => {
    const options = (question.options ?? []).map((opt) =>
      opt.id === optionId ? { ...opt, text } : opt,
    );
    onChange({ ...question, options });
  };

  const addOption = () => {
    const options = question.options ?? [];
    if (options.length >= contentLimits.options) return;
    const nextOption = { id: crypto.randomUUID(), text: `Option ${options.length + 1}` };
    onChange({ ...question, options: [...options, nextOption] });
  };

  const removeOption = (optionId: string) => {
    const options = (question.options ?? []).filter((opt) => opt.id !== optionId);
    const correctOptionIds = (question.correctOptionIds ?? []).filter((id) => id !== optionId);
    onChange({
      ...question,
      options,
      correctOptionIds:
        question.type === "multiple_choice" && correctOptionIds.length === 0 && options[0]
          ? [options[0].id]
          : correctOptionIds,
    });
  };

  const toggleCorrect = (optionId: string) => {
    if (question.type === "multiple_choice") {
      onChange({ ...question, correctOptionIds: [optionId] });
      return;
    }
    const existing = question.correctOptionIds ?? [];
    const next = existing.includes(optionId)
      ? existing.filter((id) => id !== optionId)
      : [...existing, optionId];
    onChange({ ...question, correctOptionIds: next });
  };

  return (
    <fieldset className="panel question-editor-card">
      <legend className="visually-hidden">Question {index + 1}</legend>
      <div className="question-editor-top">
        <strong>Question {index + 1}</strong>
        <div className="editor-item-actions">
          <Button
            variant="secondary"
            className="icon-button"
            disabled={index === 0}
            aria-label={`Move question ${index + 1} up`}
            onClick={() => onMove(-1)}
          >
            ↑
          </Button>
          <Button
            variant="secondary"
            className="icon-button"
            disabled={index === count - 1}
            aria-label={`Move question ${index + 1} down`}
            onClick={() => onMove(1)}
          >
            ↓
          </Button>
          <Button
            variant="quiet"
            className="compact-button"
            aria-label={`Remove question ${index + 1}`}
            onClick={onRemove}
          >
            Remove
          </Button>
        </div>
      </div>

      <div className="block-form-row">
        <div className="field">
          <label htmlFor={`${idPrefix}-type`}>Response type</label>
          <select
            id={`${idPrefix}-type`}
            className="input"
            value={question.type}
            onChange={(event) =>
              onChange(convertQuestionType(question, event.target.value as QuestionType))
            }
          >
            {Object.entries(questionTypeLabels).filter(([value]) => !autoGrade || value !== "written_response").map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <TextField
          label="Points"
          type="number"
          min={0}
          max={1000}
          value={String(question.points)}
          onChange={(event) => {
            const parsed = Number.parseInt(event.target.value, 10);
            onChange({
              ...question,
              points: Number.isFinite(parsed) && parsed >= 0 ? Math.min(1000, parsed) : 0,
            });
          }}
        />
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-prompt`}>Question prompt</label>
        <textarea
          id={`${idPrefix}-prompt`}
          className="input textarea-input"
          rows={2}
          value={question.prompt}
          placeholder="Ask a clear question for learners…"
          onChange={(event) => onChange({ ...question, prompt: event.target.value })}
        />
      </div>

      {(question.type === "multiple_choice" || question.type === "multiple_select") && (
        <div className="answer-key-section">
          <p className="answer-key-heading">
            Answer options (
            {question.type === "multiple_choice" ? "mark 1 correct" : "mark all correct"} — answer
            key stays private to teachers)
          </p>
          <div className="option-editor-list">
            {(question.options ?? []).map((option, optIdx) => {
              const isCorrect = (question.correctOptionIds ?? []).includes(option.id);
              return (
                <div key={option.id} className="option-editor-row">
                  <label className="option-correct-toggle">
                    <input
                      type={question.type === "multiple_choice" ? "radio" : "checkbox"}
                      name={`correct-${question.id}`}
                      checked={isCorrect}
                      aria-label={`Mark option ${optIdx + 1} as correct`}
                      onChange={() => toggleCorrect(option.id)}
                    />
                    <span>Correct</span>
                  </label>
                  <input
                    className="input"
                    aria-label={`Question ${index + 1} option ${optIdx + 1}`}
                    value={option.text}
                    onChange={(event) => updateOptionText(option.id, event.target.value)}
                  />
                  <Button
                    variant="quiet"
                    className="compact-button"
                    disabled={(question.options?.length ?? 0) <= 2}
                    aria-label={`Remove option ${optIdx + 1}`}
                    onClick={() => removeOption(option.id)}
                  >
                    Remove
                  </Button>
                </div>
              );
            })}
          </div>
          <details>
            <summary>Option explanations</summary>
            {(question.options ?? []).map((option, optionIndex) => (
              <TextField
                key={option.id}
                label={`Option ${optionIndex + 1} explanation (optional)`}
                value={option.explanation ?? ""}
                maxLength={2000}
                onChange={(event) =>
                  onChange({
                    ...question,
                    options: question.options?.map((item) =>
                      item.id === option.id ? { ...item, explanation: event.target.value } : item,
                    ),
                  })
                }
              />
            ))}
          </details>
          <div>
            <Button
              variant="secondary"
              className="compact-button"
              disabled={(question.options?.length ?? 0) >= contentLimits.options}
              onClick={addOption}
            >
              Add option
            </Button>
          </div>
        </div>
      )}

      {question.type === "short_answer" && (
        <div className="answer-key-section">
          <p className="answer-key-heading">
            Accepted short answers (case-insensitive, kept private to teachers and grading)
          </p>
          <div className="option-editor-list">
            {(question.acceptedAnswers ?? [""]).map((accepted, ansIdx) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Accepted answer slots are positional text inputs.
              <div key={`${question.id}-sa-${ansIdx}`} className="block-list-row">
                <TextField
                  label={`Accepted answer ${ansIdx + 1}`}
                  value={accepted}
                  placeholder="Exact expected answer"
                  onChange={(event) => {
                    const list = (question.acceptedAnswers ?? [""]).map((entry, pos) =>
                      pos === ansIdx ? event.target.value : entry,
                    );
                    onChange({ ...question, acceptedAnswers: list });
                  }}
                />
                <Button
                  variant="quiet"
                  className="compact-button"
                  disabled={(question.acceptedAnswers?.length ?? 0) <= 1}
                  aria-label={`Remove accepted answer ${ansIdx + 1}`}
                  onClick={() =>
                    onChange({
                      ...question,
                      acceptedAnswers: (question.acceptedAnswers ?? []).filter(
                        (_, pos) => pos !== ansIdx,
                      ),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
          <div>
            <Button
              variant="secondary"
              className="compact-button"
              disabled={(question.acceptedAnswers?.length ?? 0) >= contentLimits.acceptedAnswers}
              onClick={() =>
                onChange({
                  ...question,
                  acceptedAnswers: [...(question.acceptedAnswers ?? []), ""],
                })
              }
            >
              Add accepted answer
            </Button>
          </div>
        </div>
      )}

      {question.type === "fill_in_the_blanks" && (
        <div className="answer-key-section">
          <p className="answer-key-heading">Use ___ in the prompt to place each blank inline.</p>
          {(question.blankAnswers ?? []).map((answers, blankIndex, blanks) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Blanks follow the positions in the prompt.
            <div className="block-list-row" key={blankIndex}>
              <label className="field">
                Accepted answers for blank {blankIndex + 1}
                <textarea
                  className="input textarea-input"
                  rows={2}
                  maxLength={contentLimits.acceptedAnswers * 401 - 1}
                  placeholder="One accepted answer per line"
                  value={answers.join("\n")}
                  onChange={(event) => {
                    const alternatives = event.target.value.split("\n");
                    if (alternatives.length <= contentLimits.acceptedAnswers &&
                      alternatives.every((answer) => answer.length <= 400)) {
                      onChange({ ...question, blankAnswers: blanks.map((current, position) =>
                        position === blankIndex ? alternatives : current) });
                    }
                  }}
                />
              </label>
              <Button variant="quiet" disabled={blanks.length <= 1}
                aria-label={`Remove blank ${blankIndex + 1}`}
                onClick={() => onChange({ ...question, blankAnswers: blanks.filter((_, position) => position !== blankIndex) })}>
                Remove
              </Button>
            </div>
          ))}
          <div>
            <Button variant="secondary" disabled={(question.blankAnswers?.length ?? 0) >= contentLimits.questionParts}
              onClick={() => onChange({ ...question, blankAnswers: [...(question.blankAnswers ?? []), [""]] })}>
              Add blank
            </Button>
          </div>
        </div>
      )}

      {question.type === "matching" && (
        <div className="answer-key-section">
          <p className="answer-key-heading">Enter each item beside its correct match.</p>
          {(question.matchPairs ?? []).map((pair, pairIndex, pairs) => (
            <div key={pair.id} className="assessment-match-editor">
              <TextField label={`Item ${pairIndex + 1}`} maxLength={400} value={pair.left}
                onChange={(event) => onChange({ ...question, matchPairs: pairs.map((current) =>
                  current.id === pair.id ? { ...current, left: event.target.value } : current) })} />
              <TextField label={`Match ${pairIndex + 1}`} maxLength={400} value={pair.right}
                onChange={(event) => onChange({ ...question, matchPairs: pairs.map((current) =>
                  current.id === pair.id ? { ...current, right: event.target.value } : current) })} />
              <Button variant="quiet" disabled={pairs.length <= 2} aria-label={`Remove pair ${pairIndex + 1}`}
                onClick={() => onChange({ ...question, matchPairs: pairs.filter((current) => current.id !== pair.id) })}>
                Remove
              </Button>
            </div>
          ))}
          <div>
            <Button variant="secondary" disabled={(question.matchPairs?.length ?? 0) >= contentLimits.questionParts}
              onClick={() => onChange({ ...question, matchPairs: [...(question.matchPairs ?? []), createMatchPair()] })}>
              Add pair
            </Button>
          </div>
        </div>
      )}

      {question.type === "written_response" && (
        <div className="field">
          <label htmlFor={`${idPrefix}-rubric`}>
            Grading rubric / reference answer (teacher-only, hidden from students)
          </label>
          <textarea
            id={`${idPrefix}-rubric`}
            className="input textarea-input"
            rows={2}
            value={question.rubric ?? ""}
            placeholder="Criteria teachers look for when reviewing written answers…"
            onChange={(event) => onChange({ ...question, rubric: event.target.value })}
          />
        </div>
      )}

      <div className="block-form-row">
        <TextField
          label="Hint (optional, student can reveal)"
          value={question.hint ?? ""}
          placeholder="Optional nudge without giving away the answer"
          onChange={(event) => onChange({ ...question, hint: event.target.value })}
        />
        <TextField
          label="XP deducted when the hint is used"
          type="number"
          min={0}
          max={question.points}
          value={question.hintXpCost ?? Math.min(1, question.points)}
          onChange={(event) =>
            onChange({
              ...question,
              hintXpCost: Math.max(
                0,
                Math.min(question.points, Math.trunc(Number(event.target.value) || 0)),
              ),
            })
          }
        />
        <TextField
          label="Explanation (shown after checking answer)"
          value={question.explanation ?? ""}
          placeholder="Why the answer is correct"
          onChange={(event) => onChange({ ...question, explanation: event.target.value })}
        />
      </div>
    </fieldset>
  );
}

type AssessmentCanvasProps = {
  slug: string;
  courseTitle: string;
  milestoneTitle: string;
  levelTitle: string;
  activity: Activity;
  mcpStatus: McpConnectionStatus | null;
  onMcpStatusChange: (status: McpConnectionStatus) => void;
  onChange: (activity: Activity) => void;
};

export function AssessmentCanvas({
  slug,
  courseTitle,
  milestoneTitle,
  levelTitle,
  activity,
  mcpStatus,
  onMcpStatusChange,
  onChange,
}: AssessmentCanvasProps) {
  const [previewing, setPreviewing] = useState(false);
  const [showMcp, setShowMcp] = useState(false);
  const assessment: AssessmentContent = activity.assessment ?? { questions: [] };

  const updateAssessment = (next: AssessmentContent) => {
    onChange({ ...activity, assessment: next });
  };

  const addQuestion = (type: QuestionType) => {
    if (assessment.questions.length >= contentLimits.questions) return;
    updateAssessment({
      ...assessment,
      questions: [...assessment.questions, createQuestion(type)],
    });
  };

  return (
    <div className="canvas-editor">
      <header className="canvas-activity-header panel">
        <div className="canvas-activity-meta">
          <p className="course-kicker">
            {milestoneTitle} · {levelTitle}
          </p>
          <div className="canvas-activity-fields">
            <TextField
              label={`${activityKinds[activity.kind]} title`}
              value={activity.title}
              maxLength={limits.title}
              required
              onChange={(event) => onChange({ ...activity, title: event.target.value })}
            />
            <label className="field">
              <span>Activity type</span>
              <select
                className="input"
                value={activity.kind}
                onChange={(event) => {
                  const kind = event.target.value;
                  if (isActivityKind(kind)) onChange({ ...activity, kind });
                }}
              >
                {Object.entries(activityKinds)
                  .filter(([value]) => value !== "coding" && (!activity.evaluation || value === "assignment" || value === "test"))
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label className="editor-required">
              <input
                type="checkbox"
                checked={activity.required}
                onChange={(event) => onChange({ ...activity, required: event.target.checked })}
              />{" "}
              Required
            </label>
          </div>
        </div>

        <div className="source-toolbar" role="toolbar" aria-label="Assessment authoring controls">
          <Button
            variant={previewing ? "primary" : "secondary"}
            className="compact-button"
            aria-pressed={previewing}
            onClick={() => setPreviewing((current) => !current)}
          >
            {previewing ? "Back to editor" : "Preview as student"}
          </Button>
          <Button
            variant="secondary"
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
      </header>

      {showMcp && !previewing && (
        <McpConnectorPanel
          slug={slug}
          courseTitle={courseTitle}
          milestoneTitle={milestoneTitle}
          levelTitle={levelTitle}
          activityTitle={activity.title}
          activityKind={activity.kind}
          existingAssessment={assessment}
          initialStatus={mcpStatus}
          onStatusChange={onMcpStatusChange}
          onApplyAssessment={(proposedAssessment) => updateAssessment(proposedAssessment)}
        />
      )}

      {previewing ? (
        <section className="panel" aria-label="Student assessment preview">
          <h2 className="canvas-preview-title">
            {activity.title.trim() || `Untitled ${activityKinds[activity.kind].toLowerCase()}`}
          </h2>
          <AssessmentRunner
            assessment={stripAnswerKeys(assessment) ?? { questions: [] }}
            previewDraft={assessment}
          />
        </section>
      ) : (
        <div className="assessment-editor-body">
          <section className="panel">
            <div className="field">
              <label htmlFor={`instructions-${activity.id}`}>
                Instructions / brief (optional, supports Markdown)
              </label>
              <textarea
                id={`instructions-${activity.id}`}
                className="input textarea-input"
                rows={3}
                value={assessment.instructions ?? ""}
                placeholder="Explain expectations, time guidance, or problem context…"
                onChange={(event) =>
                  updateAssessment({ ...assessment, instructions: event.target.value })
                }
              />
            </div>
          </section>

          <div className="question-editor-list">
            {assessment.questions.length === 0 ? (
              <p className="panel lesson-empty-note">
                No questions yet. Add a multiple choice, multiple select, short answer, or written
                response question below.
              </p>
            ) : (
              assessment.questions.map((question, index) => (
                <QuestionEditorCard
                  key={question.id}
                  question={question}
                  autoGrade={Boolean(activity.evaluation)}
                  index={index}
                  count={assessment.questions.length}
                  onChange={(nextQuestion) =>
                    updateAssessment({
                      ...assessment,
                      questions: assessment.questions.map((item) =>
                        item.id === question.id ? nextQuestion : item,
                      ),
                    })
                  }
                  onMove={(direction) =>
                    updateAssessment({
                      ...assessment,
                      questions: shift(assessment.questions, index, direction),
                    })
                  }
                  onRemove={() =>
                    updateAssessment({
                      ...assessment,
                      questions: assessment.questions.filter((item) => item.id !== question.id),
                    })
                  }
                />
              ))
            )}
          </div>

          <section className="panel block-insert-bar" aria-label="Add question">
            <p className="block-insert-label">Add question</p>
            <div className="block-insert-buttons">
              {(Object.entries(questionTypeLabels) as Array<[QuestionType, string]>)
                .filter(([type]) => !activity.evaluation || type !== "written_response").map(
                ([type, label]) => (
                  <Button
                    key={type}
                    variant="secondary"
                    className="compact-button"
                    disabled={assessment.questions.length >= contentLimits.questions}
                    onClick={() => addQuestion(type)}
                  >
                    + {label}
                  </Button>
                ),
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
