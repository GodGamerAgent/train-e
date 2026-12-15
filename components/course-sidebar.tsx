"use client";

import Link from "next/link";
import { useState } from "react";
import {
  type ActivityKind,
  activityKinds,
  limits,
  type PublishedMilestoneNode,
} from "@/lib/courses/outline";
import { Button } from "./ui";

export type CourseSelection =
  | { kind: "overview" }
  | { kind: "milestone"; milestoneId: string }
  | { kind: "level"; milestoneId: string; levelId: string }
  | { kind: "activity"; milestoneId: string; levelId: string; activityId: string };

export type SidebarActions = {
  addMilestone: () => void;
  renameMilestone: (milestoneId: string, title: string) => void;
  moveMilestone: (milestoneId: string, direction: number) => void;
  reorderMilestone?: (sourceId: string, targetId: string) => void;
  removeMilestone: (milestoneId: string) => void;
  addLevel: (milestoneId: string) => void;
  renameLevel: (milestoneId: string, levelId: string, title: string) => void;
  moveLevel: (milestoneId: string, levelId: string, direction: number) => void;
  reorderLevel?: (milestoneId: string, sourceId: string, targetId: string) => void;
  removeLevel: (milestoneId: string, levelId: string) => void;
  addActivity: (milestoneId: string, levelId: string, kind: ActivityKind, graded?: boolean) => void;
  renameActivity: (milestoneId: string, levelId: string, activityId: string, title: string) => void;
  moveActivity: (
    milestoneId: string,
    levelId: string,
    activityId: string,
    direction: number,
  ) => void;
  reorderActivity?: (
    milestoneId: string,
    levelId: string,
    sourceId: string,
    targetId: string,
  ) => void;
  removeActivity: (milestoneId: string, levelId: string, activityId: string) => void;
};

const activityIcons: Record<ActivityKind, string> = {
  lesson: "▤",
  quiz: "◉",
  coding: "⌘",
  problem_set: "◇",
  practice: "◇",
  assignment: "✎",
  test: "⚑",
};

const addActivityControls: Array<{ kind: ActivityKind; label: string; graded?: boolean }> = [
  { kind: "lesson", label: "Add lesson" },
  { kind: "quiz", label: "Add quiz" },
  { kind: "coding", label: "Add coding problem" },
  { kind: "problem_set", label: "Add problem set" },
  { kind: "assignment", label: "Add assignment" },
  { kind: "assignment", label: "Add graded assignment", graded: true },
  { kind: "test", label: "Add test" },
];

type DragItem =
  | { kind: "milestone"; id: string }
  | { kind: "level"; milestoneId: string; id: string }
  | { kind: "activity"; milestoneId: string; levelId: string; id: string };

type CourseSidebarProps = {
  courseTitle: string;
  milestones: PublishedMilestoneNode[];
  selection: CourseSelection;
  activeMilestoneId: string | null;
  onToggleMilestone: (milestoneId: string) => void;
  onSelect: (selection: CourseSelection) => void;
  editing: boolean;
  actions?: SidebarActions;
};

export function CourseSidebar({
  courseTitle,
  milestones,
  selection,
  activeMilestoneId,
  onToggleMilestone,
  onSelect,
  editing,
  actions,
}: CourseSidebarProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [dragItem, setDragItem] = useState<DragItem | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  const startRename = (id: string, currentTitle: string) => {
    setRenamingId(id);
    setRenameValue(currentTitle);
  };

  const commitRename = (commit: (nextTitle: string) => void) => {
    const trimmed = renameValue.trim();
    if (trimmed) commit(trimmed);
    setRenamingId(null);
  };

  return (
    <nav className="sidebar-nav" aria-label="Course outline">
      <div className="sidebar-back-row">
        <Link href="/courses" className="sidebar-back-link">
          ← My courses
        </Link>
      </div>

      <div className="sidebar-top">
        <button
          type="button"
          className="sidebar-overview-btn"
          aria-current={selection.kind === "overview" ? "location" : undefined}
          onClick={() => onSelect({ kind: "overview" })}
        >
          <span className="sidebar-overview-kicker">Course overview</span>
          <strong>{courseTitle.trim() || "Untitled course"}</strong>
        </button>
      </div>

      {milestones.length === 0 ? (
        <p className="sidebar-empty">
          {editing
            ? "Add a milestone to begin building this course."
            : "No milestones published yet."}
        </p>
      ) : (
        <ol className="sidebar-milestones">
          {milestones.map((milestone, mIndex) => {
            const expanded = activeMilestoneId === milestone.id;
            const milestoneSelected =
              selection.kind === "milestone" && selection.milestoneId === milestone.id;

            return (
              <li
                key={milestone.id}
                className="sidebar-milestone-item"
                data-expanded={expanded}
                data-drop-target={dropTargetId === milestone.id}
                draggable={editing && renamingId !== milestone.id}
                onDragStart={(event) => {
                  if (!editing) return;
                  event.stopPropagation();
                  setDragItem({ kind: "milestone", id: milestone.id });
                  event.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(event) => {
                  if (!editing || dragItem?.kind !== "milestone" || dragItem.id === milestone.id) {
                    return;
                  }
                  event.preventDefault();
                  setDropTargetId(milestone.id);
                }}
                onDrop={(event) => {
                  if (!editing || dragItem?.kind !== "milestone" || dragItem.id === milestone.id) {
                    return;
                  }
                  event.preventDefault();
                  actions?.reorderMilestone?.(dragItem.id, milestone.id);
                  setDragItem(null);
                  setDropTargetId(null);
                }}
                onDragEnd={() => {
                  setDragItem(null);
                  setDropTargetId(null);
                }}
              >
                <div
                  className="sidebar-row sidebar-milestone-row"
                  data-selected={milestoneSelected}
                >
                  <button
                    type="button"
                    className="sidebar-expand-btn"
                    aria-expanded={expanded}
                    aria-label={`${expanded ? "Collapse" : "Expand"} ${milestone.title.trim() || `Milestone ${mIndex + 1}`}`}
                    onClick={() => onToggleMilestone(milestone.id)}
                  >
                    <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
                  </button>

                  {editing && renamingId === milestone.id ? (
                    <div className="sidebar-rename-row">
                      <input
                        className="input sidebar-rename-input"
                        aria-label={`Rename milestone ${mIndex + 1}`}
                        value={renameValue}
                        maxLength={limits.title}
                        onChange={(event) => setRenameValue(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitRename((title) => actions?.renameMilestone(milestone.id, title));
                          } else if (event.key === "Escape") {
                            setRenamingId(null);
                          }
                        }}
                      />
                      <Button
                        variant="quiet"
                        className="sidebar-mini-btn"
                        onClick={() =>
                          commitRename((title) => actions?.renameMilestone(milestone.id, title))
                        }
                      >
                        Save
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="sidebar-select-btn"
                      aria-current={milestoneSelected ? "location" : undefined}
                      onClick={() => onSelect({ kind: "milestone", milestoneId: milestone.id })}
                    >
                      <span className="outline-index" aria-hidden="true">
                        {mIndex + 1}
                      </span>
                      <span className="sidebar-label">
                        {milestone.title.trim() || "Untitled milestone"}
                      </span>
                    </button>
                  )}
                </div>

                {editing && actions && expanded && (
                  <div className="sidebar-edit-controls">
                    <button
                      type="button"
                      className="sidebar-ctrl-btn"
                      aria-label={`Rename milestone ${milestone.title}`}
                      onClick={() => startRename(milestone.id, milestone.title)}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="sidebar-ctrl-btn"
                      disabled={mIndex === 0}
                      aria-label={`Move milestone ${milestone.title} up`}
                      onClick={() => actions.moveMilestone(milestone.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="sidebar-ctrl-btn"
                      disabled={mIndex === milestones.length - 1}
                      aria-label={`Move milestone ${milestone.title} down`}
                      onClick={() => actions.moveMilestone(milestone.id, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="sidebar-ctrl-btn sidebar-ctrl-danger"
                      aria-label={`Remove milestone ${milestone.title}`}
                      onClick={() => actions.removeMilestone(milestone.id)}
                    >
                      Remove
                    </button>
                  </div>
                )}

                {expanded && (
                  <div className="sidebar-milestone-body">
                    <ol className="sidebar-levels">
                      {milestone.levels.map((level, lIndex) => {
                        const levelSelected =
                          selection.kind === "level" &&
                          selection.milestoneId === milestone.id &&
                          selection.levelId === level.id;
                        const locked = !editing && !level.open;

                        return (
                          <li
                            key={level.id}
                            className="sidebar-level-item"
                            data-locked={locked}
                            data-drop-target={dropTargetId === level.id}
                            draggable={editing && renamingId !== level.id}
                            onDragStart={(event) => {
                              if (!editing) return;
                              event.stopPropagation();
                              setDragItem({
                                kind: "level",
                                milestoneId: milestone.id,
                                id: level.id,
                              });
                              event.dataTransfer.effectAllowed = "move";
                            }}
                            onDragOver={(event) => {
                              if (
                                !editing ||
                                dragItem?.kind !== "level" ||
                                dragItem.milestoneId !== milestone.id ||
                                dragItem.id === level.id
                              ) {
                                return;
                              }
                              event.preventDefault();
                              event.stopPropagation();
                              setDropTargetId(level.id);
                            }}
                            onDrop={(event) => {
                              if (
                                !editing ||
                                dragItem?.kind !== "level" ||
                                dragItem.milestoneId !== milestone.id ||
                                dragItem.id === level.id
                              ) {
                                return;
                              }
                              event.preventDefault();
                              event.stopPropagation();
                              actions?.reorderLevel?.(milestone.id, dragItem.id, level.id);
                              setDragItem(null);
                              setDropTargetId(null);
                            }}
                            onDragEnd={() => {
                              setDragItem(null);
                              setDropTargetId(null);
                            }}
                          >
                            <div
                              className="sidebar-row sidebar-level-row"
                              data-selected={levelSelected}
                              data-locked={locked}
                            >
                              {editing && renamingId === level.id ? (
                                <div className="sidebar-rename-row">
                                  <input
                                    className="input sidebar-rename-input"
                                    aria-label={`Rename level ${lIndex + 1}`}
                                    value={renameValue}
                                    maxLength={limits.title}
                                    onChange={(event) => setRenameValue(event.target.value)}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") {
                                        event.preventDefault();
                                        commitRename((title) =>
                                          actions?.renameLevel(milestone.id, level.id, title),
                                        );
                                      } else if (event.key === "Escape") {
                                        setRenamingId(null);
                                      }
                                    }}
                                  />
                                  <Button
                                    variant="quiet"
                                    className="sidebar-mini-btn"
                                    onClick={() =>
                                      commitRename((title) =>
                                        actions?.renameLevel(milestone.id, level.id, title),
                                      )
                                    }
                                  >
                                    Save
                                  </Button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="sidebar-select-btn sidebar-level-btn"
                                  aria-current={levelSelected ? "location" : undefined}
                                  onClick={() =>
                                    onSelect({
                                      kind: "level",
                                      milestoneId: milestone.id,
                                      levelId: level.id,
                                    })
                                  }
                                >
                                  <span className="sidebar-level-status" aria-hidden="true">
                                    {locked ? "–" : "●"}
                                  </span>
                                  <span className="sidebar-label">
                                    {level.title.trim() || "Untitled level"}
                                  </span>
                                  {locked && <span className="sidebar-lock-tag">Locked</span>}
                                </button>
                              )}
                            </div>

                            {editing && actions && (
                              <div className="sidebar-edit-controls sidebar-level-controls">
                                <button
                                  type="button"
                                  className="sidebar-ctrl-btn"
                                  aria-label={`Rename level ${level.title}`}
                                  onClick={() => startRename(level.id, level.title)}
                                >
                                  Rename
                                </button>
                                <button
                                  type="button"
                                  className="sidebar-ctrl-btn"
                                  disabled={lIndex === 0}
                                  aria-label={`Move level ${level.title} up`}
                                  onClick={() => actions.moveLevel(milestone.id, level.id, -1)}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className="sidebar-ctrl-btn"
                                  disabled={lIndex === milestone.levels.length - 1}
                                  aria-label={`Move level ${level.title} down`}
                                  onClick={() => actions.moveLevel(milestone.id, level.id, 1)}
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  className="sidebar-ctrl-btn sidebar-ctrl-danger"
                                  aria-label={`Remove level ${level.title}`}
                                  onClick={() => actions.removeLevel(milestone.id, level.id)}
                                >
                                  Remove
                                </button>
                              </div>
                            )}

                            {level.activities.length > 0 && (
                              <ol className="sidebar-activities">
                                {level.activities.map((activity, aIndex) => {
                                  const activitySelected =
                                    selection.kind === "activity" &&
                                    selection.activityId === activity.id;

                                  return (
                                    <li
                                      key={activity.id}
                                      className="sidebar-activity-item"
                                      data-locked={locked}
                                      data-drop-target={dropTargetId === activity.id}
                                      draggable={editing && renamingId !== activity.id}
                                      onDragStart={(event) => {
                                        if (!editing) return;
                                        event.stopPropagation();
                                        setDragItem({
                                          kind: "activity",
                                          milestoneId: milestone.id,
                                          levelId: level.id,
                                          id: activity.id,
                                        });
                                        event.dataTransfer.effectAllowed = "move";
                                      }}
                                      onDragOver={(event) => {
                                        if (
                                          !editing ||
                                          dragItem?.kind !== "activity" ||
                                          dragItem.levelId !== level.id ||
                                          dragItem.id === activity.id
                                        ) {
                                          return;
                                        }
                                        event.preventDefault();
                                        event.stopPropagation();
                                        setDropTargetId(activity.id);
                                      }}
                                      onDrop={(event) => {
                                        if (
                                          !editing ||
                                          dragItem?.kind !== "activity" ||
                                          dragItem.levelId !== level.id ||
                                          dragItem.id === activity.id
                                        ) {
                                          return;
                                        }
                                        event.preventDefault();
                                        event.stopPropagation();
                                        actions?.reorderActivity?.(
                                          milestone.id,
                                          level.id,
                                          dragItem.id,
                                          activity.id,
                                        );
                                        setDragItem(null);
                                        setDropTargetId(null);
                                      }}
                                      onDragEnd={() => {
                                        setDragItem(null);
                                        setDropTargetId(null);
                                      }}
                                    >
                                      <div
                                        className="sidebar-row sidebar-activity-row"
                                        data-selected={activitySelected}
                                        data-locked={locked}
                                      >
                                        {editing && renamingId === activity.id ? (
                                          <div className="sidebar-rename-row">
                                            <input
                                              className="input sidebar-rename-input"
                                              aria-label={`Rename activity ${aIndex + 1}`}
                                              value={renameValue}
                                              maxLength={limits.title}
                                              onChange={(event) =>
                                                setRenameValue(event.target.value)
                                              }
                                              onKeyDown={(event) => {
                                                if (event.key === "Enter") {
                                                  event.preventDefault();
                                                  commitRename((title) =>
                                                    actions?.renameActivity(
                                                      milestone.id,
                                                      level.id,
                                                      activity.id,
                                                      title,
                                                    ),
                                                  );
                                                } else if (event.key === "Escape") {
                                                  setRenamingId(null);
                                                }
                                              }}
                                            />
                                            <Button
                                              variant="quiet"
                                              className="sidebar-mini-btn"
                                              onClick={() =>
                                                commitRename((title) =>
                                                  actions?.renameActivity(
                                                    milestone.id,
                                                    level.id,
                                                    activity.id,
                                                    title,
                                                  ),
                                                )
                                              }
                                            >
                                              Save
                                            </Button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            className="sidebar-select-btn sidebar-activity-btn"
                                            aria-current={activitySelected ? "location" : undefined}
                                            onClick={() =>
                                              onSelect({
                                                kind: "activity",
                                                milestoneId: milestone.id,
                                                levelId: level.id,
                                                activityId: activity.id,
                                              })
                                            }
                                          >
                                            <span
                                              className="sidebar-activity-icon"
                                              aria-hidden="true"
                                            >
                                              {activityIcons[activity.kind]}
                                            </span>
                                            <span className="sidebar-activity-copy">
                                              <span className="sidebar-label">
                                                {activity.title.trim() || "Untitled activity"}
                                              </span>
                                              <span className="sidebar-activity-meta">
                                                {activityKinds[activity.kind]}
                                                {!activity.required ? " · Optional" : ""}
                                              </span>
                                            </span>
                                          </button>
                                        )}
                                      </div>

                                      {editing && actions && (
                                        <div className="sidebar-edit-controls sidebar-activity-controls">
                                          <button
                                            type="button"
                                            className="sidebar-ctrl-btn"
                                            aria-label={`Rename ${activity.title}`}
                                            onClick={() => startRename(activity.id, activity.title)}
                                          >
                                            Rename
                                          </button>
                                          <button
                                            type="button"
                                            className="sidebar-ctrl-btn"
                                            disabled={aIndex === 0}
                                            aria-label={`Move ${activity.title} up`}
                                            onClick={() =>
                                              actions.moveActivity(
                                                milestone.id,
                                                level.id,
                                                activity.id,
                                                -1,
                                              )
                                            }
                                          >
                                            ↑
                                          </button>
                                          <button
                                            type="button"
                                            className="sidebar-ctrl-btn"
                                            disabled={aIndex === level.activities.length - 1}
                                            aria-label={`Move ${activity.title} down`}
                                            onClick={() =>
                                              actions.moveActivity(
                                                milestone.id,
                                                level.id,
                                                activity.id,
                                                1,
                                              )
                                            }
                                          >
                                            ↓
                                          </button>
                                          <button
                                            type="button"
                                            className="sidebar-ctrl-btn sidebar-ctrl-danger"
                                            aria-label={`Remove ${activity.title}`}
                                            onClick={() =>
                                              actions.removeActivity(
                                                milestone.id,
                                                level.id,
                                                activity.id,
                                              )
                                            }
                                          >
                                            Remove
                                          </button>
                                        </div>
                                      )}
                                    </li>
                                  );
                                })}
                              </ol>
                            )}

                            {editing && actions && (
                              <section
                                className="sidebar-add-activity-group"
                                aria-label={`Add items to ${level.title}`}
                              >
                                {addActivityControls.map(({ kind, label, graded }) => (
                                  <button
                                    key={label}
                                    type="button"
                                    className="sidebar-add-chip"
                                    disabled={level.activities.length >= limits.activities}
                                    onClick={() =>
                                      actions.addActivity(milestone.id, level.id, kind, graded)
                                    }
                                  >
                                    <span aria-hidden="true">+ </span>
                                    {label}
                                  </button>
                                ))}
                              </section>
                            )}
                          </li>
                        );
                      })}
                    </ol>

                    {editing && actions && (
                      <div className="sidebar-add-level-wrap">
                        <Button
                          variant="quiet"
                          className="compact-button sidebar-transparent-action"
                          disabled={milestone.levels.length >= limits.levels}
                          onClick={() => actions.addLevel(milestone.id)}
                        >
                          <span aria-hidden="true">+ </span>Add level
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {editing && actions && (
        <div className="sidebar-footer">
          <Button
            variant="quiet"
            className="sidebar-add-milestone-btn sidebar-transparent-action"
            disabled={milestones.length >= limits.milestones}
            onClick={actions.addMilestone}
          >
            <span aria-hidden="true">+ </span>Add milestone
          </Button>
        </div>
      )}
    </nav>
  );
}
