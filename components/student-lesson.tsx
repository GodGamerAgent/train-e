"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { finishLesson } from "@/lib/courses/actions";
import type { StudentActivity } from "@/lib/courses/outline";
import { LessonRenderer } from "./lesson-renderer";
import { Button, Status } from "./ui";

export function StudentLesson({
  lesson,
  activities,
  scope,
  openExercise,
}: {
  lesson: StudentActivity;
  activities: StudentActivity[];
  scope?: { slug: string; levelId: string };
  openExercise: (activityId: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(false);
  const [confirmed, setConfirmed] = useState<{ completed: boolean }>();
  const complete = lesson.completed || confirmed?.completed;
  const finishRequested = lesson.finishRequested || Boolean(confirmed);
  const mode = lesson.finishMode ?? "button";
  const exercises = (lesson.exercises ?? []).flatMap((exercise) => {
    const activity = activities.find(
      ({ id, kind }) => id === exercise.activityId && (kind === "quiz" || kind === "coding"),
    );
    return activity ? [{ activity, required: exercise.required }] : [];
  });

  function requestFinish() {
    if (!scope || complete || finishRequested || pending) return;
    const { slug, levelId } = scope;
    setError(false);
    startTransition(async () => {
      try {
        const result = await finishLesson(slug, levelId, lesson.id, mode);
        if (!result) {
          setError(true);
          return;
        }
        setConfirmed(result);
        router.refresh();
      } catch {
        setError(true);
      }
    });
  }

  function openAttached(id: string) {
    if (exercises.some(({ activity }) => activity.id === id)) openExercise(id);
  }

  return (
    <>
      <LessonRenderer
        blocks={lesson.blocks ?? []}
        actions={{
          openExercise: openAttached,
          finish: mode === "script" ? requestFinish : undefined,
        }}
      />
      {(scope || exercises.length > 0) && (
        <section className="panel lesson-progress-panel" aria-label="Lesson progress">
          {exercises.length > 0 && (
            <ul className="workspace-activity-cards" aria-label="Attached exercises">
              {exercises.map(({ activity, required }) => (
                <li key={activity.id} className="level-entry">
                  <div className="level-entry-copy">
                    <strong>{activity.title}</strong>
                    <p>
                      {required ? "Required" : "Optional"}
                      {activity.completed ? " · Passed" : ""}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => openAttached(activity.id)}>
                    Open exercise
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {complete ? (
            <div>
              <Status tone="success">Lesson complete</Status>
            </div>
          ) : finishRequested ? (
            <p role="status">Finish saved. Pass the required exercises to complete the lesson.</p>
          ) : (
            scope &&
            (mode === "button" ? (
              <Button disabled={pending} onClick={requestFinish}>
                {pending ? "Saving…" : "Finish lesson"}
              </Button>
            ) : (
              <p>Use the finish action inside the lesson.</p>
            ))
          )}
          {error && <p role="alert">Could not save the finish action. Try again.</p>}
        </section>
      )}
    </>
  );
}
