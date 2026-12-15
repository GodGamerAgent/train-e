import { type CodingProblem, parseCodingProblem, type StudentCodingProblem } from "./coding";
import {
  type AssessmentContent,
  type LessonBlock,
  parseAssessment,
  parseLessonBlocks,
  type StudentAssessmentContent,
  stripAnswerKeys,
} from "./content";
import { type Evaluation, parseEvaluation, type StudentEvaluation, studentEvaluation } from "./evaluation";

export const activityKinds = {
  lesson: "Lesson",
  quiz: "Quiz",
  coding: "Coding problem",
  problem_set: "Problem set",
  practice: "Practice",
  assignment: "Assignment",
  test: "Test",
} as const;

export type ActivityKind = keyof typeof activityKinds;
export type LessonExercise = { activityId: string; required: boolean };

export function isLessonKind(kind: ActivityKind): boolean {
  return kind === "lesson";
}

export type Activity = {
  id: string;
  title: string;
  kind: ActivityKind;
  required: boolean;
  blocks?: LessonBlock[];
  assessment?: AssessmentContent;
  coding?: CodingProblem;
  manual?: ManualAssignment;
  evaluation?: Evaluation;
  xp?: number;
  finishMode?: "button" | "script";
  exercises?: LessonExercise[];
};

export type ManualAssignment = { brief: string; rubric: string; xp: number };
export type AssignmentSubmission = {
  id: string;
  cycle: number;
  evidence: string;
  repository: string;
  status: "pending" | "changes_requested" | "approved";
  feedback: string | null;
  submitted_at: string;
};

export type StudentActivity = {
  id: string;
  title: string;
  kind: ActivityKind;
  required: boolean;
  completed?: boolean;
  finishRequested?: boolean;
  xp?: number;
  finishMode?: "button" | "script";
  exercises?: LessonExercise[];
  blocks?: LessonBlock[];
  assessment?: StudentAssessmentContent;
  coding?: StudentCodingProblem;
  manual?: ManualAssignment;
  submissions?: AssignmentSubmission[];
  evaluation?: StudentEvaluation;
  cycle?: number;
  progress?: keyof typeof activityProgressLabels;
};

export const activityProgressLabels = {
  complete: "Complete", review: "Waiting for review", changes: "Changes requested",
  working: "In progress", grading: "Waiting for grading", retry: "Pass mark not met", missing: "To do",
} as const;

export type MilestoneInterview = {
  id: string; cycle: number; state: "working" | "pending" | "passed" | "failed";
  scheduledAt: string | null; meeting: string | null; feedback: string | null;
};

export type Level = { id: string; title: string; activities: Activity[] };
export type Milestone = { id: string; title: string; levels: Level[] };
export type Outline = Milestone[];

export type PublishedLevelNode = {
  id: string;
  title: string;
  open: boolean;
  completed?: boolean;
  held?: boolean;
  activities: StudentActivity[];
};

export type PublishedMilestoneNode = {
  id: string;
  title: string;
  levels: PublishedLevelNode[];
  interviews?: MilestoneInterview[];
};

export type PublishedMap = {
  title: string;
  version: number;
  milestones: PublishedMilestoneNode[];
  completed?: boolean;
};

export type PublishedLevel = {
  title: string;
  courseTitle: string;
  version: number;
  activities: StudentActivity[];
};

export const limits = {
  milestones: 12,
  levels: 24,
  activities: 24,
  title: 160,
  bytes: 900_000,
};

export function toStudentActivity(activity: Activity, includeContent: boolean): StudentActivity {
  const base: StudentActivity = {
    id: activity.id,
    title: activity.title,
    kind: activity.kind,
    required: activity.required,
  };
  if (!includeContent) return base;
  if (activity.manual) return { ...base, manual: activity.manual };
  if (isLessonKind(activity.kind)) {
    return { ...base, blocks: activity.blocks, xp: activity.xp, finishMode: activity.finishMode, exercises: activity.exercises };
  }
  if (activity.coding) {
    const { statement, constraints, starter, xp, hintXpCost, samples, hint } = activity.coding;
    return {
      ...base,
      coding: {
        statement,
        constraints,
        starter,
        xp,
        hintXpCost,
        samples,
        hasHint: Boolean(hint?.trim()),
      },
    };
  }
  const safeAssessment = stripAnswerKeys(activity.assessment);
  return { ...base, assessment: safeAssessment, evaluation: activity.evaluation ? studentEvaluation(activity.evaluation) : undefined };
}

export function outlineMap(
  outline: Outline,
  includeLockedContent = false,
): PublishedMap["milestones"] {
  const first = outline[0]?.levels[0]?.id;
  return outline.map(({ id, title, levels }) => ({
    id,
    title,
    levels: levels.map((level) => {
      const open = level.id === first;
      return {
        id: level.id,
        title: level.title,
        open,
        activities: level.activities.map((activity) =>
          toStudentActivity(activity, open || includeLockedContent),
        ),
      };
    }),
  }));
}

export function isActivityKind(value: string): value is ActivityKind {
  return Object.hasOwn(activityKinds, value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function isLevelId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}

export function parseOutline(value: unknown, publishing = false): Outline | undefined {
  const ids = new Set<string>();
  function node(input: unknown) {
    if (
      !isRecord(input) ||
      typeof input.id !== "string" ||
      !isLevelId(input.id) ||
      ids.has(input.id) ||
      typeof input.title !== "string"
    )
      return null;
    const title = input.title.trim();
    if (!title || Array.from(title).length > limits.title) return null;
    ids.add(input.id);
    return { id: input.id, title };
  }
  if (!Array.isArray(value) || value.length > limits.milestones || (publishing && !value.length))
    return undefined;
  const outline: Outline = [];
  for (const item of value) {
    const milestone = node(item);
    if (
      !milestone ||
      !Array.isArray(item.levels) ||
      item.levels.length > limits.levels ||
      (publishing && !item.levels.length)
    )
      return undefined;
    const levels: Level[] = [];
    for (const entry of item.levels) {
      const level = node(entry);
      if (!level || !Array.isArray(entry.activities) || entry.activities.length > limits.activities)
        return undefined;
      const activities: Activity[] = [];
      for (const task of entry.activities) {
        const activity = node(task);
        if (
          !activity ||
          typeof task.kind !== "string" ||
          !isActivityKind(task.kind) ||
          typeof task.required !== "boolean"
        )
          return undefined;

        const parsed: Activity = {
          ...activity,
          kind: task.kind,
          required: task.required,
        };

        if (task.manual !== undefined) {
          const config = task.manual;
          if (task.kind !== "assignment" || task.assessment || !isRecord(config) ||
            typeof config.brief !== "string" || config.brief.length > 8000 ||
            typeof config.rubric !== "string" || config.rubric.length > 8000 ||
            typeof config.xp !== "number" || !Number.isInteger(config.xp) || config.xp < 0 || config.xp > 1000 ||
            (publishing && (!config.brief.trim() || !config.rubric.trim()))) return undefined;
          parsed.manual = { brief: config.brief, rubric: config.rubric, xp: config.xp };
        }

        if (task.kind === "lesson") {
          if (task.xp !== undefined) {
            if (typeof task.xp !== "number" || !Number.isInteger(task.xp) || task.xp < 0 || task.xp > 1000) return undefined;
            parsed.xp = task.xp;
          }
          if (task.finishMode !== undefined) {
            if (task.finishMode !== "button" && task.finishMode !== "script") return undefined;
            parsed.finishMode = task.finishMode;
          }
          if (task.exercises !== undefined) {
            if (!Array.isArray(task.exercises) || task.exercises.length > limits.activities) return undefined;
            const exercises: LessonExercise[] = [];
            for (const exercise of task.exercises) {
              if (!isRecord(exercise) || typeof exercise.activityId !== "string" || !isLevelId(exercise.activityId) ||
                typeof exercise.required !== "boolean" || exercises.some((item) => item.activityId === exercise.activityId)) return undefined;
              exercises.push({ activityId: exercise.activityId, required: exercise.required });
            }
            parsed.exercises = exercises;
          }
        }

        if (task.kind === "coding") {
          const coding = parseCodingProblem(task.coding, publishing);
          if (!coding) return undefined;
          activities.push({ ...parsed, coding });
          continue;
        }

        if (task.blocks !== undefined && task.blocks !== null) {
          const blocks = parseLessonBlocks(task.blocks);
          if (!blocks) return undefined;
          if (isLessonKind(task.kind)) parsed.blocks = blocks;
        }

        if (task.assessment !== undefined && task.assessment !== null) {
          const assessment = parseAssessment(task.assessment);
          if (!assessment) return undefined;
          if (!isLessonKind(task.kind)) parsed.assessment = assessment;
        }
        if (task.evaluation !== undefined) {
          if (parsed.manual || !["assignment", "test"].includes(parsed.kind)) return undefined;
          const config = parseEvaluation(task.evaluation, publishing, isLevelId);
          if (!config || parsed.assessment?.questions.some(({ type }) => type === "written_response") ||
            (publishing && !config.coding.length && !parsed.assessment?.questions.length)) return undefined;
          parsed.evaluation = config;
        }

        activities.push(parsed);
      }
      levels.push({ ...level, activities });
    }
    outline.push({ ...milestone, levels });
  }
  return outline;
}
