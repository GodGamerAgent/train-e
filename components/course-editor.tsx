"use client";

import { defaultEvaluation } from "@/lib/courses/evaluation";
import { blankCodingProblem } from "@/lib/courses/coding";
import Link from "next/link";
import { type ReactNode, useActionState, useId, useMemo, useState } from "react";
import { type DraftResult, saveDraft } from "@/lib/courses/actions";
import { createLessonBlock, createQuestion } from "@/lib/courses/content";
import {
  type Activity,
  type ActivityKind,
  isLessonKind,
  limits,
  type Outline,
  outlineMap,
  type PublishedMap,
} from "@/lib/courses/outline";
import type { McpConnectionStatus } from "@/lib/mcp/connector";
import { FormFeedback } from "./auth-forms";
import type { CourseSelection, SidebarActions } from "./course-sidebar";
import { CourseWorkspace } from "./course-workspace";
import { Button } from "./ui";

function shiftById<T extends { id: string }>(items: T[], id: string, direction: number): T[] {
  const index = items.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function reorderById<T extends { id: string }>(
  items: T[],
  sourceId: string,
  targetId: string,
): T[] {
  const from = items.findIndex((item) => item.id === sourceId);
  const to = items.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0 || from === to) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

const defaultActivityTitles: Record<ActivityKind, string> = {
  lesson: "New lesson",
  quiz: "New quiz",
  coding: "New coding problem",
  problem_set: "New problem set",
  practice: "New practice",
  assignment: "New assignment",
  test: "New test",
};

const initialResult: DraftResult = { kind: "idle" };

export function CourseEditor({
  slug,
  startingTitle,
  startingOutline,
  startingRevision,
  latestVersion,
  published,
  initiallyEditing,
  initialMcpStatus,
}: {
  slug: string;
  startingTitle: string;
  startingOutline: Outline;
  startingRevision: number;
  latestVersion: number | undefined;
  published: {
    title: string;
    versionLabel: string;
    trackAttempts: boolean;
    milestones: PublishedMap["milestones"];
    empty: ReactNode;
  };
  initiallyEditing: boolean;
  initialMcpStatus: McpConnectionStatus;
}) {
  const [result, action, pending] = useActionState(saveDraft.bind(null, slug), initialResult);
  const [title, setTitle] = useState(startingTitle);
  const [outline, setOutline] = useState(startingOutline);
  const [editing, setEditing] = useState(initiallyEditing);
  const [mcpStatus, setMcpStatus] = useState<McpConnectionStatus | null>(initialMcpStatus);
  const [selection, setSelection] = useState<CourseSelection>({ kind: "overview" });
  const [activeMilestoneId, setActiveMilestoneId] = useState<string | null>(
    () =>
      (initiallyEditing ? startingOutline[0]?.id : published.milestones[0]?.id) ??
      startingOutline[0]?.id ??
      null,
  );

  const revision = result.revision ?? startingRevision;
  const currentVersion = result.publishedVersion ?? latestVersion;

  const draftMilestones = useMemo(() => outlineMap(outline, true), [outline]);

  const handleSelect = (next: CourseSelection) => {
    setSelection(next);
    if (next.kind !== "overview") {
      setActiveMilestoneId(next.milestoneId);
    }
  };

  const toggleMilestone = (milestoneId: string) => {
    setActiveMilestoneId((current) => (current === milestoneId ? null : milestoneId));
  };

  const updateActivity = (milestoneId: string, levelId: string, updated: Activity) => {
    setOutline((current) =>
      current.map((milestone) =>
        milestone.id !== milestoneId
          ? milestone
          : {
              ...milestone,
              levels: milestone.levels.map((level) =>
                level.id !== levelId
                  ? level
                  : {
                      ...level,
                      activities: level.activities.map((activity) => {
                        if (activity.id === updated.id) return updated;
                        if (updated.kind === "quiz" || updated.kind === "coding") return activity;
                        if (activity.kind === "lesson" && activity.exercises?.some(
                          ({ activityId }) => activityId === updated.id,
                        )) {
                          return {
                            ...activity,
                            exercises: activity.exercises.filter(({ activityId }) => activityId !== updated.id),
                          };
                        }
                        return activity;
                      }),
                    },
              ),
            },
      ),
    );
  };

  const sidebarActions: SidebarActions = {
    addMilestone: () => {
      if (outline.length >= limits.milestones) return;
      const milestoneId = crypto.randomUUID();
      setOutline((current) => [
        ...current,
        { id: milestoneId, title: "New milestone", levels: [] },
      ]);
      setActiveMilestoneId(milestoneId);
      setSelection({ kind: "milestone", milestoneId });
    },
    renameMilestone: (milestoneId, nextTitle) => {
      setOutline((current) =>
        current.map((m) => (m.id === milestoneId ? { ...m, title: nextTitle } : m)),
      );
    },
    moveMilestone: (milestoneId, direction) => {
      setOutline((current) => shiftById(current, milestoneId, direction));
    },
    reorderMilestone: (sourceId, targetId) => {
      setOutline((current) => reorderById(current, sourceId, targetId));
    },
    removeMilestone: (milestoneId) => {
      setOutline((current) => current.filter((m) => m.id !== milestoneId));
      setSelection((sel) =>
        sel.kind !== "overview" && sel.milestoneId === milestoneId ? { kind: "overview" } : sel,
      );
      setActiveMilestoneId((current) => (current === milestoneId ? null : current));
    },
    addLevel: (milestoneId) => {
      const target = outline.find((m) => m.id === milestoneId);
      if (!target || target.levels.length >= limits.levels) return;
      const levelId = crypto.randomUUID();
      setOutline((current) =>
        current.map((m) =>
          m.id === milestoneId
            ? {
                ...m,
                levels: [...m.levels, { id: levelId, title: "New level", activities: [] }],
              }
            : m,
        ),
      );
      setActiveMilestoneId(milestoneId);
      setSelection({ kind: "level", milestoneId, levelId });
    },
    renameLevel: (milestoneId, levelId, nextTitle) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId
            ? m
            : {
                ...m,
                levels: m.levels.map((l) => (l.id === levelId ? { ...l, title: nextTitle } : l)),
              },
        ),
      );
    },
    moveLevel: (milestoneId, levelId, direction) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId ? m : { ...m, levels: shiftById(m.levels, levelId, direction) },
        ),
      );
    },
    reorderLevel: (milestoneId, sourceId, targetId) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId ? m : { ...m, levels: reorderById(m.levels, sourceId, targetId) },
        ),
      );
    },
    removeLevel: (milestoneId, levelId) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId ? m : { ...m, levels: m.levels.filter((l) => l.id !== levelId) },
        ),
      );
      setSelection((sel) =>
        (sel.kind === "level" || sel.kind === "activity") && sel.levelId === levelId
          ? { kind: "milestone", milestoneId }
          : sel,
      );
    },
    addActivity: (milestoneId, levelId, kind, graded) => {
      const targetLevel = outline
        .find((m) => m.id === milestoneId)
        ?.levels.find((l) => l.id === levelId);
      if (!targetLevel || targetLevel.activities.length >= limits.activities) return;
      const activityId = crypto.randomUUID();
      const created: Activity = {
        id: activityId,
        title: defaultActivityTitles[kind],
        kind,
        required: true,
        ...(isLessonKind(kind)
          ? { blocks: [createLessonBlock("heading"), createLessonBlock("text")] }
          : kind === "coding"
            ? { coding: blankCodingProblem }
            : kind === "test" || graded
              ? { evaluation: defaultEvaluation, assessment: { instructions: "", questions: [] } }
            : kind === "assignment"
              ? { manual: { brief: "", rubric: "", xp: 0 } }
            : { assessment: { instructions: "", questions: [createQuestion("multiple_choice")] } }),
      };
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId
            ? m
            : {
                ...m,
                levels: m.levels.map((l) =>
                  l.id !== levelId ? l : { ...l, activities: [...l.activities, created] },
                ),
              },
        ),
      );
      setActiveMilestoneId(milestoneId);
      setSelection({ kind: "activity", milestoneId, levelId, activityId });
    },
    renameActivity: (milestoneId, levelId, activityId, nextTitle) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId
            ? m
            : {
                ...m,
                levels: m.levels.map((l) =>
                  l.id !== levelId
                    ? l
                    : {
                        ...l,
                        activities: l.activities.map((a) =>
                          a.id === activityId ? { ...a, title: nextTitle } : a,
                        ),
                      },
                ),
              },
        ),
      );
    },
    moveActivity: (milestoneId, levelId, activityId, direction) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId
            ? m
            : {
                ...m,
                levels: m.levels.map((l) =>
                  l.id !== levelId
                    ? l
                    : { ...l, activities: shiftById(l.activities, activityId, direction) },
                ),
              },
        ),
      );
    },
    reorderActivity: (milestoneId, levelId, sourceId, targetId) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId
            ? m
            : {
                ...m,
                levels: m.levels.map((l) =>
                  l.id !== levelId
                    ? l
                    : { ...l, activities: reorderById(l.activities, sourceId, targetId) },
                ),
              },
        ),
      );
    },
    removeActivity: (milestoneId, levelId, activityId) => {
      setOutline((current) =>
        current.map((m) =>
          m.id !== milestoneId
            ? m
            : {
                ...m,
                levels: m.levels.map((l) =>
                  l.id !== levelId
                    ? l
                    : { ...l, activities: l.activities.filter((a) => a.id !== activityId).map((a) =>
                      a.exercises?.some((exercise) => exercise.activityId === activityId)
                        ? { ...a, exercises: a.exercises.filter((exercise) => exercise.activityId !== activityId) }
                        : a) },
                ),
              },
        ),
      );
      setSelection((sel) =>
        sel.kind === "activity" && sel.activityId === activityId
          ? { kind: "level", milestoneId, levelId }
          : sel,
      );
    },
  };

  const handleToggleEditing = () => {
    const nextEditing = !editing;
    setEditing(nextEditing);
    const nextMilestones = nextEditing ? draftMilestones : published.milestones;
    setSelection((current) => {
      if (current.kind === "overview") return current;
      const m = nextMilestones.find((item) => item.id === current.milestoneId);
      if (!m) return { kind: "overview" };
      if (current.kind === "milestone") return current;
      const l = m.levels.find((item) => item.id === current.levelId);
      if (!l) return { kind: "overview" };
      if (current.kind === "level") return current;
      const a = l.activities.find((item) => item.id === current.activityId);
      return a ? current : { kind: "overview" };
    });
    setActiveMilestoneId((current) =>
      nextMilestones.some((m) => m.id === current) ? current : (nextMilestones[0]?.id ?? null),
    );
  };

  const availableXp = outline.flatMap((milestone) => milestone.levels).flatMap((level) => level.activities)
    .reduce((total, activity) => total + (activity.manual?.xp ?? activity.evaluation?.xp ?? activity.coding?.xp ??
      activity.xp ?? activity.assessment?.questions.reduce((sum, question) => sum + question.points, 0) ?? 0), 0);
  const draftFormId = useId();
  const toolbar = (
    <div className="editor-toolbar">
      <div className="section-heading">
        {editing && (
          <div className="editor-state">
            <strong>Editing draft</strong>
            <span>
              {currentVersion
                ? `Published version ${currentVersion}`
                : "Awaiting first publication"}
            </span>
            <span>{availableXp} XP available in this draft</span>
          </div>
        )}
        <div className="editor-submit">
          <Button variant="secondary" disabled={pending} onClick={handleToggleEditing}>
            {editing ? "View course" : "Edit course"}
          </Button>
          {!editing && <Link className="button button-secondary" href={`/instructor/courses/${slug}/reviews`}>Assignment reviews</Link>}
          {!editing && <Link className="button button-secondary" href={`/instructor/courses/${slug}/progress`}>Course progress</Link>}
          {editing && (
            <>
              <Button
                type="submit"
                form={draftFormId}
                variant="secondary"
                name="intent"
                value="save"
                disabled={pending}
              >
                Save draft
              </Button>
              <Button type="submit" form={draftFormId} name="intent" value="publish" disabled={pending}>
                Publish
              </Button>
            </>
          )}
        </div>
      </div>
      {editing &&
        (pending ? (
          <p className="editor-pending" role="status">
            Saving course…
          </p>
        ) : (
          <FormFeedback
            result={result.fields?.title ? { ...result, message: result.fields.title } : result}
          />
        ))}
    </div>
  );

  return (
    <div className="course-editor" data-editing={editing}>
      {editing && (
        <form id={draftFormId} aria-label="Edit course draft" action={action} noValidate>
          <input type="hidden" name="title" value={title} />
          <input type="hidden" name="outline" value={JSON.stringify(outline)} />
          <input type="hidden" name="revision" value={revision} />
        </form>
      )}

      <CourseWorkspace
        slug={slug}
        title={editing ? title : published.title}
        versionLabel={editing ? "Draft" : published.versionLabel}
        trackAttempts={published.trackAttempts}
        milestones={editing ? draftMilestones : published.milestones}
        empty={
          editing ? (
            <p className="panel portal-empty">Add a milestone from the sidebar to start.</p>
          ) : (
            published.empty
          )
        }
        editing={editing}
        draftOutline={outline}
        titleError={result.fields?.title}
        onTitleChange={setTitle}
        onUpdateActivity={updateActivity}
        sidebarActions={sidebarActions}
        selection={selection}
        onSelect={handleSelect}
        activeMilestoneId={activeMilestoneId}
        onToggleMilestone={toggleMilestone}
        mcpStatus={mcpStatus}
        onMcpStatusChange={setMcpStatus}
        toolbar={toolbar}
      />
    </div>
  );
}
