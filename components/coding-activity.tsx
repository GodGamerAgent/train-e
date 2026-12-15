"use client";

import { CodeWorkbench } from "@/features/code-workbench/components/CodeWorkbench";
import {
  blankCodingProblem,
  codingLimits,
  type CodingProblem,
  type StudentCodingProblem,
} from "@/lib/courses/coding";
import type { Activity } from "@/lib/courses/outline";
import { Button, TextField } from "./ui";

export function CodingEditor({
  activity,
  onChange,
  evaluationPoints,
}: {
  activity: Activity;
  evaluationPoints?: number;
  onChange: (item: Activity) => void;
}) {
  const evaluationTask = evaluationPoints !== undefined;
  const problem = activity.coding ?? blankCodingProblem;
  function update(fields: Partial<CodingProblem>) {
    onChange({ ...activity, coding: { ...problem, ...fields } });
  }
  return (
    <section className="panel coding-editor" aria-label="Coding problem editor">
      <h1>Coding problem</h1>
      {!evaluationTask && <label className="editor-required">
        <input
          type="checkbox"
          checked={activity.required}
          onChange={(event) => onChange({ ...activity, required: event.target.checked })}
        />
        Required
      </label>}
      <TextField
        label="Problem title"
        value={activity.title}
        onChange={(event) => onChange({ ...activity, title: event.target.value })}
        maxLength={160}
      />
      {(
        [
          ["statement", "Problem statement", codingLimits.text],
          ["constraints", "Constraints", codingLimits.text],
          ["starter", "JavaScript starter code", codingLimits.code],
          ["hint", "Hint (optional)", codingLimits.text],
        ] as const
      ).map(([field, label, maxLength]) => (
        <label className="field" key={field}>
          {label}
          <textarea
            className="input"
            rows={field === "starter" ? 7 : 3}
            maxLength={maxLength}
            value={problem[field] ?? ""}
            onChange={(event) => update({ [field]: event.target.value })}
          />
        </label>
      ))}
      <details className="coding-cases">
        <summary>Scripts</summary>
        <label className="field">
          JavaScript judge script
          <textarea
            className="input coding-text"
            rows={7}
            maxLength={codingLimits.code}
            value={problem.driverCode ?? ""}
            onChange={(event) => update({ driverCode: event.target.value })}
          />
        </label>
        <p>Use <code>{"{{CODE}}"}</code> to place the student’s code in the script. Otherwise the script runs after their code.</p>
      </details>
      <div className="coding-columns">
        {!evaluationTask && <TextField
          label="First-submission XP"
          type="number"
          min={0}
          max={1000}
          value={problem.xp}
          onChange={(event) => {
            const xp = Math.max(0, Math.min(1000, Math.trunc(Number(event.target.value) || 0)));
            update({ xp, hintXpCost: Math.min(xp, problem.hintXpCost) });
          }}
        />}
        <TextField
          label="XP deducted when the hint is used"
          type="number"
          min={0}
          max={evaluationPoints ?? problem.xp}
          value={problem.hintXpCost}
          onChange={(event) =>
            update({
              xp: evaluationPoints ?? problem.xp,
              hintXpCost: Math.max(
                0,
                Math.min(evaluationPoints ?? problem.xp, Math.trunc(Number(event.target.value) || 0)),
              ),
            })
          }
        />
      </div>
      {(["samples", "hidden"] as const).map((field) => (
        <fieldset className="coding-cases" key={field}>
          <legend>{field === "samples" ? "Sample cases" : "Hidden grading cases"}</legend>
          {problem[field].map((test, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Test cases are positional editor fields.
            <div className="coding-columns" key={index}>
              {(["input", "output"] as const).map((side) => (
                <label className="field" key={side}>
                  {field === "samples" ? "Sample" : "Hidden"} {index + 1} {side}
                  <textarea
                    className="input coding-text"
                    rows={2}
                    maxLength={codingLimits.io}
                    value={test[side]}
                    onChange={(event) =>
                      update({
                        [field]: problem[field].map((item, i) =>
                          i === index ? { ...item, [side]: event.target.value } : item,
                        ),
                      })
                    }
                  />
                </label>
              ))}
              <Button
                variant="quiet"
                onClick={() => update({ [field]: problem[field].filter((_, i) => i !== index) })}
              >
                Remove case {index + 1}
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            disabled={problem[field].length >= codingLimits.cases}
            onClick={() => update({ [field]: [...problem[field], { input: "", output: "" }] })}
          >
            {field === "samples" ? "Add sample" : "Add hidden case"}
          </Button>
        </fieldset>
      ))}
    </section>
  );
}

export function CodingRunner({
  problem,
  slug,
  levelId,
  activityId,
  allowed,
  title,
}: {
  problem: StudentCodingProblem;
  slug: string;
  levelId: string;
  activityId: string;
  allowed: boolean;
  title: string;
}) {
  return (
    <CodeWorkbench
      problemId={activityId}
      scope={{ course: slug, level: levelId }}
      allowed={allowed}
      problem={{
        id: activityId,
        slug: activityId,
        title,
        tags: [],
        timeMs: 1000,
        memoryMb: 64,
        statement: problem.statement,
        constraints: problem.constraints,
        defaultLanguage: "javascript",
        hasHint: problem.hasHint,
        hintXpCost: problem.hintXpCost,
        starters: {
          javascript: problem.starter,
          python: "# Read from stdin and print your answer.\n",
          cpp: "#include <iostream>\nint main() {\n    return 0;\n}\n",
          java: "public class Main {\n    public static void main(String[] args) {\n    }\n}\n",
        },
        cases: problem.samples.map(({ input, output }) => ({
          input,
          expectedOutput: output,
          isHidden: false,
        })),
      }}
    />
  );
}
