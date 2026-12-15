"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { activityKinds, activityProgressLabels, isLessonKind, type StudentActivity } from "@/lib/courses/outline";
import { CodingRunner } from "./coding-activity";
import { AssessmentRunner } from "./assessment-runner";
import { StudentLesson } from "./student-lesson";
import { EvaluationRunner } from "./evaluation-runner";
import { ManualAssignmentView } from "./manual-assignment";

export function SampleActivities({
  slug,
  levelId,
  activities,
  trackAttempts = false,
}: {
  slug?: string;
  levelId?: string;
  activities: StudentActivity[];
  trackAttempts?: boolean;
}) {
  const [activeId, setActiveId] = useState<string | null>(activities[0]?.id ?? null);
  const router = useRouter();

  function selectActivity(id: string) {
    setActiveId(id);
    if (trackAttempts) router.refresh();
  }

  if (!activities.length) return <p>No activities in this level yet.</p>;

  const active = activities.find((item) => item.id === activeId) ?? activities[0];

  return (
    <div className="level-activities-stack">
      <ul className="activity-list">
        {activities.map((activity) => {
          const selected = activity.id === active?.id;
          return (
            <li key={activity.id}>
              <button
                type="button"
                className="activity-list-button"
                aria-current={selected ? "true" : undefined}
                onClick={() => selectActivity(activity.id)}
              >
                <span className="activity-symbol" aria-hidden="true">
                  {isLessonKind(activity.kind) ? "▤" : "◇"}
                </span>
                <div>
                  <strong>{activity.title.trim() || "Untitled activity"}</strong>
                  <p>
                    {activityKinds[activity.kind]} · {activity.required ? "Required" : "Optional"}
                    {activity.progress && ` · ${activityProgressLabels[activity.progress]}`}
                  </p>
                </div>
              </button>
            </li>
          );
        })}
      </ul>

      {active && (
        <section className="panel level-activity-stage" aria-label={active.title}>
          <header className="student-activity-head">
            <p className="course-kicker">
              {activityKinds[active.kind]} · {active.required ? "Required" : "Optional"}
            </p>
            <h2>{active.title}</h2>
          </header>
          {isLessonKind(active.kind) ? (
            <StudentLesson key={active.id} lesson={active} activities={activities}
              scope={trackAttempts && slug && levelId ? { slug, levelId } : undefined} openExercise={selectActivity} />
          ) : active.evaluation && slug && levelId ? (
            <EvaluationRunner key={active.id} config={active.evaluation} assessment={active.assessment}
              slug={slug} level={levelId} activity={active.id} enrolled={trackAttempts} timed={active.kind === "test"} cycle={active.cycle} />
          ) : active.manual && slug && levelId ? (
            <ManualAssignmentView key={active.id} manual={active.manual} submissions={active.submissions}
              slug={slug} level={levelId} enrolled={trackAttempts} activity={active.id} cycle={active.cycle} />
          ) : active.coding && slug && levelId ? (
            <CodingRunner
              key={active.id}
              title={active.title}
              problem={active.coding}
              slug={slug}
              levelId={levelId}
              activityId={active.id}
              allowed={trackAttempts}
            />
          ) : (
            <AssessmentRunner
              key={active.id}
              assessment={active.assessment ?? { questions: [] }}
              gradingContext={
                slug && levelId
                  ? { slug, levelId, activityId: active.id, trackAttempts }
                  : undefined
              }
            />
          )}
        </section>
      )}
    </div>
  );
}
