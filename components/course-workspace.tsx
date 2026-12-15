"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  type Activity,
  type ActivityKind,
  activityKinds,
  activityProgressLabels,
  isLessonKind,
  limits,
  type Outline,
  outlineMap,
  type PublishedMap,
  type PublishedMilestoneNode,
} from "@/lib/courses/outline";
import type { McpConnectionStatus } from "@/lib/mcp/connector";
import { AssessmentCanvas } from "./assessment-canvas";
import { CodingEditor, CodingRunner } from "./coding-activity";
import { AssessmentRunner } from "./assessment-runner";
import { CourseCover } from "./course-cover";
import { CourseTrainMap } from "./course-train-map";
import { type CourseSelection, CourseSidebar, type SidebarActions } from "./course-sidebar";
import { EvaluationEditor } from "./evaluation-editor";
import { EvaluationRunner } from "./evaluation-runner";
import { InterviewNotice } from "./interviews";
import { LessonCanvas } from "./lesson-canvas";
import { ManualAssignmentEditor, ManualAssignmentView } from "./manual-assignment";
import { StudentLesson } from "./student-lesson";
import { Button, Status } from "./ui";

const quickAddControls: Array<{ kind: ActivityKind; label: string; graded?: boolean }> = [
  { kind: "lesson", label: "Add lesson" },
  { kind: "quiz", label: "Add quiz" },
  { kind: "coding", label: "Add coding problem" },
  { kind: "problem_set", label: "Add problem set" },
  { kind: "assignment", label: "Add assignment" },
  { kind: "assignment", label: "Add graded assignment", graded: true },
  { kind: "test", label: "Add test" },
];

type CourseWorkspaceProps = {
  slug: string;
  title: string;
  versionLabel: string;
  trackAttempts: boolean;
  milestones: PublishedMap["milestones"];
  empty?: ReactNode;
  editing?: boolean;
  /** Full editable draft outline (only present when editing is true). */
  draftOutline?: Outline;
  titleError?: string;
  onTitleChange?: (title: string) => void;
  onUpdateActivity?: (milestoneId: string, levelId: string, activity: Activity) => void;
  sidebarActions?: SidebarActions;
  selection: CourseSelection;
  onSelect: (selection: CourseSelection) => void;
  activeMilestoneId: string | null;
  onToggleMilestone: (milestoneId: string) => void;
  mcpStatus?: McpConnectionStatus | null;
  onMcpStatusChange?: (status: McpConnectionStatus) => void;
  toolbar?: ReactNode;
};

function findPreviousLevelTitle(milestones: PublishedMilestoneNode[], targetLevelId: string) {
  const flat = milestones.flatMap((m) => m.levels);
  const idx = flat.findIndex((lvl) => lvl.id === targetLevelId);
  return idx > 0 ? flat[idx - 1]?.title : undefined;
}

function describeSelection(
  selection: CourseSelection,
  milestones: PublishedMilestoneNode[],
  courseTitle: string,
): string {
  if (selection.kind === "overview") return courseTitle.trim() || "Course overview";
  const milestone = milestones.find((m) => m.id === selection.milestoneId);
  if (!milestone) return courseTitle.trim() || "Course overview";
  if (selection.kind === "milestone") return milestone.title.trim() || "Untitled milestone";
  const level = milestone.levels.find((l) => l.id === selection.levelId);
  if (!level) return milestone.title.trim() || "Untitled milestone";
  if (selection.kind === "level") return level.title.trim() || "Untitled level";
  const activity = level.activities.find((a) => a.id === selection.activityId);
  return activity?.title.trim() || level.title.trim() || "Lesson";
}

export function CourseWorkspace({
  slug,
  title,
  versionLabel,
  trackAttempts,
  milestones,
  empty,
  editing = false,
  draftOutline,
  titleError,
  onTitleChange,
  onUpdateActivity,
  sidebarActions,
  selection,
  onSelect,
  activeMilestoneId,
  onToggleMilestone,
  mcpStatus = null,
  onMcpStatusChange,
  toolbar,
}: CourseWorkspaceProps) {
  const router = useRouter();
  const [mobileOutlineOpen, setMobileOutlineOpen] = useState(false);
  const [manualOutlineCollapsed, setManualOutlineCollapsed] = useState<boolean>();
  const [outlinePreview, setOutlinePreview] = useState(false);
  const outlineArea = useRef<HTMLDivElement>(null);
  const outlinePanel = useRef<HTMLElement>(null);
  const outlineToggle = useRef<HTMLButtonElement>(null);

  const flattenedLevels = useMemo(() => milestones.flatMap((m) => m.levels), [milestones]);
  const currentLabel = describeSelection(selection, milestones, title);

  const selectedMilestone =
    selection.kind !== "overview"
      ? milestones.find((m) => m.id === selection.milestoneId)
      : undefined;
  const selectedLevel =
    selection.kind === "level" || selection.kind === "activity"
      ? selectedMilestone?.levels.find((l) => l.id === selection.levelId)
      : undefined;
  const selectedStudentActivity =
    selection.kind === "activity"
      ? selectedLevel?.activities.find((a) => a.id === selection.activityId)
      : undefined;
  const codingActive = !editing && Boolean(selectedLevel?.open && selectedStudentActivity?.coding);
  const desktopOutlineCollapsed = manualOutlineCollapsed ?? codingActive;
  const outlineOverlayOpen = desktopOutlineCollapsed && outlinePreview;
  const outlineExpanded = !desktopOutlineCollapsed || outlineOverlayOpen;

  useEffect(() => {
    if (!outlineOverlayOpen) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !outlineArea.current?.contains(event.target)) {
        setOutlinePreview(false);
      }
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (outlinePanel.current?.contains(document.activeElement)) outlineToggle.current?.focus();
      setOutlinePreview(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [outlineOverlayOpen]);

  const handleSelect = (next: CourseSelection) => {
    onSelect(next);
    if (trackAttempts && !editing) router.refresh();
    setMobileOutlineOpen(false);
    if (desktopOutlineCollapsed && outlinePanel.current?.contains(document.activeElement)) {
      outlineToggle.current?.focus();
    }
    setOutlinePreview(false);
  };

  const selectedDraftMilestone =
    editing && selection.kind !== "overview"
      ? draftOutline?.find((m) => m.id === selection.milestoneId)
      : undefined;
  const selectedDraftLevel =
    editing && (selection.kind === "level" || selection.kind === "activity")
      ? selectedDraftMilestone?.levels.find((l) => l.id === selection.levelId)
      : undefined;
  const selectedDraftActivity =
    editing && selection.kind === "activity"
      ? selectedDraftLevel?.activities.find((a) => a.id === selection.activityId)
      : undefined;

  const renderOverview = () => (
    <div className="workspace-overview">
      <header className="course-banner">
        <div className="course-banner-copy">
          <p className="course-kicker">{versionLabel}</p>
          {editing && onTitleChange ? (
            <div className="wysiwyg-banner-title-wrap">
              <h1 className="wysiwyg-heading-shell" aria-label={title.trim() || "Untitled course"}>
                <input
                  type="text"
                  className="wysiwyg-inline-input wysiwyg-banner-title-input"
                  aria-label="Working title"
                  aria-invalid={titleError ? true : undefined}
                  value={title}
                  maxLength={limits.title}
                  required
                  placeholder="Untitled course"
                  onChange={(event) => onTitleChange(event.target.value)}
                />
              </h1>
              {titleError && <small className="field-error">{titleError}</small>}
            </div>
          ) : (
            <h1>{title.trim() || "Untitled course"}</h1>
          )}
          {milestones.length > 0 && (
            <p>
              {milestones.length} {milestones.length === 1 ? "milestone" : "milestones"}{" "}
              <span aria-hidden="true">·</span> {flattenedLevels.length}{" "}
              {flattenedLevels.length === 1 ? "level" : "levels"}
            </p>
          )}
        </div>
        <div className="course-banner-art">
          <CourseCover slug={slug} sizes="(min-width: 880px) 400px, 80vw" />
        </div>
      </header>

      {milestones.length === 0 ? (
        empty
      ) : !editing ? (
        <CourseTrainMap slug={slug} milestones={milestones} select={handleSelect} />
      ) : (
        <div className="level-map">
          {milestones.map((milestone, index) => (
            <section className="panel level-milestone" key={milestone.id}>
              <header className="milestone-header">
                <p className="course-kicker">Milestone {index + 1}</p>
                <h2>{milestone.title.trim() || "Untitled milestone"}</h2>
              </header>
              {milestone.levels.length === 0 ? (
                <p className="lesson-empty-note">Add a level to this milestone from the sidebar.</p>
              ) : (
                <ol className="level-list">
                  {milestone.levels.map((level) => {
                    const locked = !editing && !level.open;
                    const prevTitle = findPreviousLevelTitle(milestones, level.id);
                    return (
                      <li key={level.id} className="level-entry" data-locked={locked}>
                        <div className="level-entry-copy">
                          <h3>{level.title.trim() || "Untitled level"}</h3>
                          <p>
                            {!locked
                              ? `${level.activities.length} ${level.activities.length === 1 ? "activity" : "activities"} · Ready to start`
                              : `Finish “${prevTitle ?? "the previous level"}” to unlock this level.`}
                          </p>
                        </div>
                        <div className="level-entry-actions">
                          {editing ? (
                            <Button
                              variant="quiet"
                              className="compact-button nested-transparent-btn"
                              onClick={() =>
                                handleSelect({
                                  kind: "level",
                                  milestoneId: milestone.id,
                                  levelId: level.id,
                                })
                              }
                            >
                              Edit level
                            </Button>
                          ) : level.open ? (
                            <>
                              <Button
                                variant="quiet"
                                className="compact-button nested-transparent-btn"
                                onClick={() =>
                                  handleSelect({
                                    kind: "level",
                                    milestoneId: milestone.id,
                                    levelId: level.id,
                                  })
                                }
                              >
                                View in course
                              </Button>
                              <Link
                                className="button button-primary compact-button"
                                href={`/courses/${slug}/levels/${level.id}`}
                              >
                                Open level
                              </Link>
                            </>
                          ) : (
                            <Status tone="locked">Locked</Status>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );

  const renderMilestoneCanvas = () => {
    if (!selectedMilestone) return renderOverview();
    const milestoneIndex = milestones.findIndex((m) => m.id === selectedMilestone.id);

    return (
      <section className="panel workspace-node-canvas" aria-label="Milestone details">
        <p className="course-kicker">Milestone {milestoneIndex + 1}</p>
        {!editing && <InterviewNotice interviews={selectedMilestone.interviews} />}
        {editing && selectedDraftMilestone && sidebarActions ? (
          <div className="canvas-node-editor">
            <h1
              className="wysiwyg-heading-shell"
              aria-label={selectedDraftMilestone.title.trim() || "Untitled milestone"}
            >
              <input
                type="text"
                className="wysiwyg-inline-input wysiwyg-doc-title"
                aria-label="Milestone title"
                value={selectedDraftMilestone.title}
                maxLength={limits.title}
                required
                placeholder="Untitled milestone"
                onChange={(event) =>
                  sidebarActions.renameMilestone(selectedDraftMilestone.id, event.target.value)
                }
              />
            </h1>
            <div className="editor-item-actions">
              <Button
                variant="quiet"
                className="compact-button nested-transparent-btn"
                disabled={selectedDraftMilestone.levels.length >= limits.levels}
                onClick={() => sidebarActions.addLevel(selectedDraftMilestone.id)}
              >
                <span aria-hidden="true">+ </span>Add level
              </Button>
            </div>
          </div>
        ) : (
          <h1 className="workspace-node-title">
            {selectedMilestone.title.trim() || "Untitled milestone"}
          </h1>
        )}

        {selectedMilestone.levels.length === 0 ? (
          <p className="lesson-empty-note">
            No levels in this milestone yet. Use Add level to create one.
          </p>
        ) : (
          <ol className="level-list">
            {selectedMilestone.levels.map((level) => {
              const locked = !editing && !level.open;
              const prevTitle = findPreviousLevelTitle(milestones, level.id);
              return (
                <li key={level.id} className="level-entry" data-locked={locked}>
                  <div className="level-entry-copy">
                    <h2>{level.title.trim() || "Untitled level"}</h2>
                    <p>
                      {!locked
                        ? `${level.activities.length} ${level.activities.length === 1 ? "activity" : "activities"}`
                        : `Finish “${prevTitle ?? "the previous level"}” to unlock this level.`}
                    </p>
                  </div>
                  <div className="level-entry-actions">
                    {!locked ? (
                      <Button
                        variant="quiet"
                        className="compact-button nested-transparent-btn"
                        onClick={() =>
                          handleSelect({
                            kind: "level",
                            milestoneId: selectedMilestone.id,
                            levelId: level.id,
                          })
                        }
                      >
                        {editing ? "Edit level" : "Open in canvas"}
                      </Button>
                    ) : (
                      <Status tone="locked">Locked</Status>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    );
  };

  const renderLevelCanvas = () => {
    if (!selectedMilestone || !selectedLevel) return renderOverview();
    const locked = !editing && !selectedLevel.open;
    const prevTitle = findPreviousLevelTitle(milestones, selectedLevel.id);

    if (locked) {
      return (
        <section className="panel workspace-node-canvas locked-stage" aria-label="Locked level">
          <p className="course-kicker">{selectedMilestone.title}</p>
          <h1 className="workspace-node-title">{selectedLevel.title}</h1>
          <div>
            <Status tone="locked">Locked</Status>
          </div>
          <p className="lesson-empty-note">
            {selectedLevel.held ? "On hold until the earlier milestone interview is passed." : `Finish “${prevTitle ?? "the previous level"}” to unlock this level.`}
          </p>
        </section>
      );
    }

    return (
      <section className="panel workspace-node-canvas" aria-label="Level details">
        <div className="section-heading">
          <div className="level-heading-inline">
            <p className="course-kicker">{selectedMilestone.title}</p>
            {editing && selectedDraftLevel && sidebarActions ? (
              <h1
                className="wysiwyg-heading-shell"
                aria-label={selectedDraftLevel.title.trim() || "Untitled level"}
              >
                <input
                  type="text"
                  className="wysiwyg-inline-input wysiwyg-doc-title"
                  aria-label="Level title"
                  value={selectedDraftLevel.title}
                  maxLength={limits.title}
                  required
                  placeholder="Untitled level"
                  onChange={(event) =>
                    sidebarActions.renameLevel(
                      selectedMilestone.id,
                      selectedDraftLevel.id,
                      event.target.value,
                    )
                  }
                />
              </h1>
            ) : (
              <h1 className="workspace-node-title">
                {selectedLevel.title.trim() || "Untitled level"}
              </h1>
            )}
          </div>
          {!editing && selectedLevel.open && (
            <Link
              className="button button-quiet compact-button nested-transparent-btn"
              href={`/courses/${slug}/levels/${selectedLevel.id}`}
            >
              Open standalone level
            </Link>
          )}
        </div>

        {editing && selectedDraftLevel && sidebarActions && (
          <div className="block-insert-buttons">
            {quickAddControls.map(({ kind, label, graded }) => (
              <button
                key={label}
                type="button"
                className="wysiwyg-palette-btn"
                disabled={selectedDraftLevel.activities.length >= limits.activities}
                onClick={() =>
                  sidebarActions.addActivity(selectedMilestone.id, selectedDraftLevel.id, kind, graded)
                }
              >
                <span aria-hidden="true">+ </span>
                {label}
              </button>
            ))}
          </div>
        )}

        {selectedLevel.activities.length === 0 ? (
          <p className="lesson-empty-note">No lessons or activities in this level yet.</p>
        ) : (
          <ul className="workspace-activity-cards">
            {selectedLevel.activities.map((activity) => (
              <li key={activity.id} className="level-entry">
                <div className="level-entry-copy">
                  <h2>{activity.title.trim() || "Untitled activity"}</h2>
                  <p>
                    {activityKinds[activity.kind]} · {activity.required ? "Required" : "Optional"}
                    {activity.progress && ` · ${activityProgressLabels[activity.progress]}`}
                  </p>
                </div>
                <Button
                  variant={editing ? "quiet" : "primary"}
                  className={editing ? "compact-button nested-transparent-btn" : "compact-button"}
                  onClick={() =>
                    handleSelect({
                      kind: "activity",
                      milestoneId: selectedMilestone.id,
                      levelId: selectedLevel.id,
                      activityId: activity.id,
                    })
                  }
                >
                  {editing ? "Edit" : isLessonKind(activity.kind) ? "Read lesson" : "Start"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };

  const renderActivityCanvas = () => {
    if (!selectedMilestone || !selectedLevel || !selectedStudentActivity) {
      return renderOverview();
    }

    if (editing && selectedDraftActivity && onUpdateActivity) {
      if (selectedDraftActivity.manual) {
        return <ManualAssignmentEditor activity={selectedDraftActivity}
          onChange={(item) => onUpdateActivity(selectedMilestone.id, selectedLevel.id, item)} />;
      }
      if (selectedDraftActivity.kind === "coding") {
        return (
          <CodingEditor
            key={selectedDraftActivity.id}
            activity={selectedDraftActivity}
            onChange={(item) => onUpdateActivity?.(selectedMilestone.id, selectedLevel.id, item)}
          />
        );
      }
      if (isLessonKind(selectedDraftActivity.kind)) {
        return (
          <LessonCanvas
            key={selectedDraftActivity.id}
            slug={slug}
            courseTitle={title}
            milestoneTitle={selectedMilestone.title}
            levelTitle={selectedLevel.title}
            activity={selectedDraftActivity}
            levelActivities={selectedDraftLevel?.activities ?? []}
            mcpStatus={mcpStatus}
            onMcpStatusChange={(next) => onMcpStatusChange?.(next)}
            onChange={(updated) =>
              onUpdateActivity(selectedMilestone.id, selectedLevel.id, updated)
            }
          />
        );
      }
      return (
        <div className="workflow-panel">
        {selectedDraftActivity.evaluation && <EvaluationEditor config={selectedDraftActivity.evaluation} timed={selectedDraftActivity.kind === "test"}
          change={(evaluation) => onUpdateActivity(selectedMilestone.id, selectedLevel.id, { ...selectedDraftActivity, evaluation })} />}
        <AssessmentCanvas
          key={selectedDraftActivity.id}
          slug={slug}
          courseTitle={title}
          milestoneTitle={selectedMilestone.title}
          levelTitle={selectedLevel.title}
          activity={selectedDraftActivity}
          mcpStatus={mcpStatus}
          onMcpStatusChange={(next) => onMcpStatusChange?.(next)}
          onChange={(updated) => onUpdateActivity(selectedMilestone.id, selectedLevel.id, updated)}
        />
        </div>
      );
    }

    if (!selectedLevel.open) {
      const prevTitle = findPreviousLevelTitle(milestones, selectedLevel.id);
      return (
        <section className="panel workspace-node-canvas locked-stage" aria-label="Locked activity">
          <p className="course-kicker">
            {selectedMilestone.title} · {selectedLevel.title}
          </p>
          <h1 className="workspace-node-title">{selectedStudentActivity.title}</h1>
          <div>
            <Status tone="locked">Locked</Status>
          </div>
          <p className="lesson-empty-note">
            {selectedLevel.held ? "On hold until the earlier milestone interview is passed." : `Finish “${prevTitle ?? "the previous level"}” to unlock this level.`}
          </p>
        </section>
      );
    }

    const idx = selectedLevel.activities.findIndex((a) => a.id === selectedStudentActivity.id);
    const prevActivity = idx > 0 ? selectedLevel.activities[idx - 1] : undefined;
    const nextActivity =
      idx >= 0 && idx < selectedLevel.activities.length - 1
        ? selectedLevel.activities[idx + 1]
        : undefined;

    return (
      <article className="panel student-activity-canvas" data-coding={codingActive}>
        <header className="student-activity-head">
          <p className="course-kicker">
            {selectedMilestone.title} · {selectedLevel.title}
          </p>
          <h1>{selectedStudentActivity.title.trim() || "Untitled activity"}</h1>
          <div className="student-activity-badges">
            <span className="meta-pill">{activityKinds[selectedStudentActivity.kind]}</span>
            <span className="meta-pill">
              {selectedStudentActivity.required ? "Required" : "Optional"}
            </span>
          </div>
        </header>

        <div className="student-activity-body">
          {isLessonKind(selectedStudentActivity.kind) ? (
            <StudentLesson key={`${selectedStudentActivity.id}-${selectedStudentActivity.cycle ?? 1}`} lesson={selectedStudentActivity} activities={selectedLevel.activities}
              scope={trackAttempts ? { slug, levelId: selectedLevel.id } : undefined}
              openExercise={(activityId) => handleSelect({ kind: "activity", milestoneId: selectedMilestone.id, levelId: selectedLevel.id, activityId })} />
          ) : selectedStudentActivity.evaluation ? (
            <EvaluationRunner key={`${selectedStudentActivity.id}-${selectedStudentActivity.cycle ?? 1}`} config={selectedStudentActivity.evaluation}
              assessment={selectedStudentActivity.assessment} enrolled={trackAttempts}
              slug={slug} level={selectedLevel.id} activity={selectedStudentActivity.id} timed={selectedStudentActivity.kind === "test"} cycle={selectedStudentActivity.cycle} />
          ) : selectedStudentActivity.manual ? (
            <ManualAssignmentView key={`${selectedStudentActivity.id}-${selectedStudentActivity.cycle ?? 1}`} manual={selectedStudentActivity.manual}
              submissions={selectedStudentActivity.submissions} enrolled={trackAttempts} cycle={selectedStudentActivity.cycle}
              slug={slug} level={selectedLevel.id} activity={selectedStudentActivity.id} />
          ) : selectedStudentActivity.coding ? (
            <CodingRunner
              key={`${selectedStudentActivity.id}-${selectedStudentActivity.cycle ?? 1}`}
              title={selectedStudentActivity.title}
              problem={selectedStudentActivity.coding}
              slug={slug}
              levelId={selectedLevel.id}
              activityId={selectedStudentActivity.id}
              allowed={trackAttempts}
            />
          ) : (
            <AssessmentRunner
              key={`${selectedStudentActivity.id}-${selectedStudentActivity.cycle ?? 1}`}
              assessment={selectedStudentActivity.assessment ?? { questions: [] }}
              gradingContext={{
                slug,
                levelId: selectedLevel.id,
                activityId: selectedStudentActivity.id,
                trackAttempts,
              }}
            />
          )}
        </div>

        {(prevActivity || nextActivity) && (
          <nav className="activity-pager" aria-label="Level activity navigation">
            {prevActivity ? (
              <Button
                variant="quiet"
                className="compact-button nested-transparent-btn"
                onClick={() =>
                  handleSelect({
                    kind: "activity",
                    milestoneId: selectedMilestone.id,
                    levelId: selectedLevel.id,
                    activityId: prevActivity.id,
                  })
                }
              >
                ← {prevActivity.title}
              </Button>
            ) : (
              <span />
            )}
            {nextActivity && (
              <Button
                variant="primary"
                className="compact-button"
                onClick={() =>
                  handleSelect({
                    kind: "activity",
                    milestoneId: selectedMilestone.id,
                    levelId: selectedLevel.id,
                    activityId: nextActivity.id,
                  })
                }
              >
                {nextActivity.title} →
              </Button>
            )}
          </nav>
        )}
      </article>
    );
  };

  return (
    <div className="course-workspace" data-editing={editing}>
      <div className="mobile-outline-bar">
        <button
          type="button"
          className="mobile-outline-toggle"
          aria-expanded={mobileOutlineOpen}
          aria-controls="course-outline-drawer"
          onClick={() => setMobileOutlineOpen((open) => !open)}
        >
          <span className="mobile-outline-toggle-copy">
            <span className="course-kicker">Course outline</span>
            <strong>{currentLabel}</strong>
          </span>
          <span className="mobile-outline-chevron" aria-hidden="true">
            {mobileOutlineOpen ? "Hide ▲" : "Browse ▼"}
          </span>
        </button>
      </div>

      <div
        className="workspace-shell"
        data-outline-collapsed={desktopOutlineCollapsed}
        data-coding={codingActive}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: Hover supplements the keyboard-operable outline toggle inside this area. */}
        <div
          className="workspace-outline"
          ref={outlineArea}
          onPointerEnter={(event) => {
            if (desktopOutlineCollapsed && event.pointerType === "mouse") setOutlinePreview(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setOutlinePreview(false);
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOutlinePreview(false);
          }}
        >
          <div className="desktop-outline-controls">
            <Button
              className="desktop-outline-toggle"
              variant="quiet"
              ref={outlineToggle}
              aria-controls="course-outline-drawer"
              aria-expanded={outlineExpanded}
              aria-label={desktopOutlineCollapsed ? "Show course outline" : "Collapse course outline"}
              title={desktopOutlineCollapsed ? "Show course outline" : "Collapse course outline"}
              onClick={() => {
                setManualOutlineCollapsed(!desktopOutlineCollapsed);
                setOutlinePreview(false);
              }}
            >
              {desktopOutlineCollapsed ? <PanelLeftOpen size={18} aria-hidden /> : <PanelLeftClose size={18} aria-hidden />}
            </Button>
          </div>
          <aside
            id="course-outline-drawer"
            className="workspace-sidebar"
            ref={outlinePanel}
            data-mobile-open={mobileOutlineOpen}
            data-desktop-open={outlineExpanded}
          >
            <CourseSidebar
              courseTitle={title}
              milestones={milestones}
              selection={selection}
              activeMilestoneId={activeMilestoneId}
              onToggleMilestone={onToggleMilestone}
              onSelect={handleSelect}
              editing={editing}
              actions={sidebarActions}
            />
          </aside>
        </div>

        <div className="workspace-main">
          <div className="workspace-main-inner">
            {toolbar}
            {selection.kind === "overview" && renderOverview()}
            {selection.kind === "milestone" && renderMilestoneCanvas()}
            {selection.kind === "level" && renderLevelCanvas()}
            {selection.kind === "activity" && renderActivityCanvas()}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Standalone read-only wrapper for students viewing `/courses/[slug]`.
 */
export function StudentCourseView({
  slug,
  title,
  versionLabel,
  trackAttempts,
  milestones,
  empty,
}: {
  slug: string;
  title: string;
  versionLabel: string;
  trackAttempts: boolean;
  milestones: PublishedMap["milestones"];
  empty?: ReactNode;
}) {
  const [selection, setSelection] = useState<CourseSelection>({ kind: "overview" });
  const [activeMilestoneId, setActiveMilestoneId] = useState<string | null>(
    () => milestones[0]?.id ?? null,
  );

  const handleSelect = (next: CourseSelection) => {
    setSelection(next);
    if (next.kind !== "overview") {
      setActiveMilestoneId(next.milestoneId);
    }
  };

  return (
    <CourseWorkspace
      slug={slug}
      title={title}
      versionLabel={versionLabel}
      trackAttempts={trackAttempts}
      milestones={milestones}
      empty={empty}
      selection={selection}
      onSelect={handleSelect}
      activeMilestoneId={activeMilestoneId}
      onToggleMilestone={(id) => setActiveMilestoneId((current) => (current === id ? null : id))}
    />
  );
}

export { outlineMap };
