"use client";

import { BookOpen, Check, ClipboardList, Code2, Flag, LockKeyhole, TrainFront } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { activityKinds, activityProgressLabels, type PublishedMilestoneNode } from "@/lib/courses/outline";
import type { CourseSelection } from "./course-sidebar";
import { InterviewNotice } from "./interviews";

export function CourseTrainMap({
  slug,
  milestones,
  select,
}: {
  slug: string;
  milestones: PublishedMilestoneNode[];
  select: (selection: CourseSelection) => void;
}) {
  const id = useId();
  const levels = milestones.flatMap((milestone) => milestone.levels);
  const available = levels.filter((level) => level.open).flatMap((level) => level.activities);
  const required = available.filter((activity) => activity.required);
  const route = required.length ? required : available;
  const current = route.find((activity) => !activity.completed);
  const completed = levels
    .flatMap((level) => level.activities)
    .filter((activity) => activity.completed).length;
  const total = levels.reduce((count, level) => count + level.activities.length, 0);
  const trainStop = current ?? route.at(-1);

  return (
    <section className="train-map" aria-labelledby={`${id}-heading`}>
      <header className="train-map-header">
        <div>
          <h2 id={`${id}-heading`}>Course route</h2>
          <p>
            {completed} of {total} activities completed
          </p>
          {milestones.length > 0 && milestones.every(({ interviews }) => interviews?.[0]?.state === "passed") &&
            <p role="status">Course complete</p>}
        </div>
        {trainStop && (
          <a className="button button-secondary" href={`#${id}-${trainStop.id}`}>
            <TrainFront size={18} aria-hidden="true" /> Find your train
          </a>
        )}
      </header>
      {[...milestones].reverse().map((milestone) => (
        <section className="train-milestone" key={milestone.id} aria-label={milestone.title}>
          <header className="train-station">
            <Flag size={19} aria-hidden="true" />
            <h3>{milestone.title}</h3>
            {milestone.levels.length > 0 && milestone.levels.every((level) => level.completed) && (
              <span className="train-station-complete">
                <Check size={16} aria-hidden="true" /> Complete
              </span>
            )}
          </header>
          <InterviewNotice interviews={milestone.interviews} />
          {[...milestone.levels].reverse().map((level) => (
            <div className="train-leg" key={level.id}>
              <ol className="train-stops" reversed aria-label={level.title}>
                {[...level.activities].reverse().map((activity, index) => {
                  const state = !level.open
                    ? "locked"
                    : activity.completed
                      ? "complete"
                      : current?.id === activity.id
                        ? "current"
                        : "open";
                  const Icon =
                    state === "complete"
                      ? Check
                      : state === "locked"
                        ? LockKeyhole
                        : activity.kind === "lesson"
                          ? BookOpen
                          : activity.kind === "coding"
                            ? Code2
                            : ClipboardList;
                  return (
                    <li className="train-stop" id={`${id}-${activity.id}`} key={activity.id}>
                      {index < level.activities.length - 1 && (
                        <svg
                          className="train-track"
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          aria-hidden="true"
                        >
                          <path
                            className="train-track-ties"
                            d="M 0 0 C 0 52 100 48 100 100"
                            vectorEffect="non-scaling-stroke"
                          />
                          <path
                            className="train-track-rails"
                            d="M 0 0 C 0 52 100 48 100 100"
                            vectorEffect="non-scaling-stroke"
                          />
                          <path
                            className="train-track-gap"
                            d="M 0 0 C 0 52 100 48 100 100"
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>
                      )}
                      {activity.id === trainStop?.id && (
                        <span className="train-engine" role="img" aria-label="Your train">
                          <TrainFront size={27} aria-hidden="true" />
                        </span>
                      )}
                      <button
                        type="button"
                        data-state={state}
                        aria-current={state === "current" ? "step" : undefined}
                        className="train-platform"
                        onClick={() =>
                          select({
                            kind: "activity",
                            milestoneId: milestone.id,
                            levelId: level.id,
                            activityId: activity.id,
                          })
                        }
                      >
                        <span className="train-stop-marker">
                          <Icon size={22} aria-hidden="true" />
                        </span>
                        <span className="train-platform-copy">
                          <strong>{activity.title}</strong>
                          <small>
                            {activityKinds[activity.kind]} ·{" "}
                            {state === "complete"
                              ? "Complete"
                              : state === "locked"
                                ? "Locked"
                                : activity.progress && activity.progress !== "missing"
                                  ? activityProgressLabels[activity.progress]
                                  : state === "current" ? "Up next" : "Available"}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              <div className="train-level-controls">
                <button
                  className="train-level"
                  type="button"
                  onClick={() =>
                    select({ kind: "level", milestoneId: milestone.id, levelId: level.id })
                  }
                >
                  {level.title}
                  {!level.open ? " · Locked" : ""}
                </button>
                {level.open && (
                  <Link
                    className="button button-quiet compact-button"
                    href={`/courses/${slug}/levels/${level.id}`}
                  >
                    Open level
                  </Link>
                )}
              </div>
              {level.held ? <p className="train-lock-note">On hold until the earlier milestone interview is passed. Your work is saved.</p> : !level.open && (
                <p className="train-lock-note">
                  Finish “
                  {levels.find((prior) => prior.open && !prior.completed)?.title ??
                    "the previous level"}
                  ” to unlock this level.
                </p>
              )}
            </div>
          ))}
        </section>
      ))}
    </section>
  );
}
