"use client";

import { blankCodingProblem } from "@/lib/courses/coding";
import type { Evaluation } from "@/lib/courses/evaluation";
import type { Activity } from "@/lib/courses/outline";
import { CodingEditor } from "./coding-activity";
import { Button } from "./ui";

export function EvaluationEditor({
  config,
  timed,
  change,
}: {
  config: Evaluation;
  timed: boolean;
  change: (config: Evaluation) => void;
}) {
  const fields = [
    ["xp", "XP for passing", 0, 1000],
    ["passPercent", "Pass mark (%)", 1, 100],
    ...(timed
      ? ([
          ["durationMinutes", "Duration (minutes)", 1, 180],
          ["attemptLimit", "Attempt limit", 1, 10],
        ] as const)
      : []),
  ] as const;
  return (
    <section className="panel workflow-panel" aria-label="Grading settings">
      <h2>Grading settings</h2>
      <div className="workflow-actions">
        {fields.map(([key, label, min, max]) => (
          <label className="field" key={key}>
            {label}
            <input
              className="input"
              type="number"
              min={min}
              max={max}
              value={config[key]}
              onChange={(event) =>
                change({
                  ...config,
                  [key]: Math.max(
                    min,
                    Math.min(max, Math.trunc(event.target.valueAsNumber || min)),
                  ),
                })
              }
            />
          </label>
        ))}
      </div>
      <label>
        <input
          type="checkbox"
          checked={config.sampleRuns}
          onChange={(event) => change({ ...config, sampleRuns: event.target.checked })}
        />{" "}
        Allow sample runs
      </label>
      <label className="field">
        Feedback release
        <select
          className="input"
          value={config.release}
          onChange={(event) =>
            change({
              ...config,
              release: event.target.value as Evaluation["release"],
              releaseAt: config.releaseAt ?? new Date(Date.now() + 3600000).toISOString(),
            })
          }
        >
          <option value="immediate">Detailed feedback after grading</option>
          <option value="score">Score only</option>
          <option value="scheduled">Detailed feedback at a scheduled time</option>
        </select>
      </label>
      {config.release === "scheduled" && (
        <label className="field">
          Release time (UTC)
          <input
            className="input"
            type="datetime-local"
            value={config.releaseAt?.slice(0, 16) ?? ""}
            onChange={(event) => {
              if (event.target.value)
                change({ ...config, releaseAt: new Date(`${event.target.value}Z`).toISOString() });
            }}
          />
        </label>
      )}
      <h3>Coding tasks</h3>
      {config.coding.map((task) => {
        function replace(next: Activity, points = task.points) {
          if (!next.coding) return;
          const coding = { ...next.coding, xp: points, hintXpCost: Math.min(points, next.coding.hintXpCost) };
          change({
            ...config,
            coding: config.coding.map((other) =>
              other.id === task.id ? { ...task, title: next.title, coding, points } : other,
            ),
          });
        }
        return (
          <details className="panel workflow-panel" key={task.id}>
            <summary>
              {task.title} · {task.points} points
            </summary>
            <label className="field">
              Coding task points
              <input
                className="input"
                type="number"
                min={1}
                max={1000}
                value={task.points}
                onChange={(event) =>
                  replace(
                    task,
                    Math.max(1, Math.min(1000, Math.trunc(event.target.valueAsNumber || 1))),
                  )
                }
              />
            </label>
            <CodingEditor activity={task} onChange={replace} evaluationPoints={task.points} />
            <Button
              variant="secondary"
              onClick={() =>
                change({ ...config, coding: config.coding.filter(({ id }) => id !== task.id) })
              }
            >
              Remove coding task
            </Button>
          </details>
        );
      })}
      <Button
        variant="secondary"
        disabled={config.coding.length >= 8}
        onClick={() =>
          change({
            ...config,
            coding: [
              ...config.coding,
              {
                id: crypto.randomUUID(),
                kind: "coding",
                required: true,
                title: "Coding task",
                points: 5,
                coding: blankCodingProblem,
              },
            ],
          })
        }
      >
        Add coding task
      </Button>
    </section>
  );
}
