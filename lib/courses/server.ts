import "server-only";

import { notFound } from "next/navigation";
import {
  assignedCourses,
  type Principal,
  requirePrincipal,
  type ScopedCourse,
  scopedCourse,
} from "@/lib/access/server";
import { stripAnswerKeys } from "./content";
import {
  isLevelId,
  outlineMap,
  parseOutline,
  type PublishedLevel,
  type PublishedMap,
  type StudentActivity,
} from "./outline";

export async function loadDraft(principal: Principal, course: ScopedCourse) {
  const [draft, latest] = await Promise.all([
    principal.client
      .from("course_drafts")
      .select("working_title, outline, revision")
      .eq("course_id", course.id)
      .maybeSingle(),
    principal.client
      .from("course_versions")
      .select("number, draft_revision")
      .eq("course_id", course.id)
      .order("number", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (draft.error || latest.error) throw new Error("Could not load the draft.");
  if (!draft.data) return null;
  const outline = parseOutline(draft.data.outline ?? []);
  if (!outline) throw new Error("The saved outline is invalid.");
  return { course, draft: draft.data, outline, latest: latest.data };
}

export async function courseWorkspace(slug: string) {
  const principal = await requirePrincipal();
  const [enrollment, assignment] = await Promise.all([
    scopedCourse(principal, "student", slug),
    scopedCourse(principal, "instructor", slug),
  ]);
  const course = enrollment ?? assignment;
  if (!course) notFound();
  return {
    principal,
    course,
    enrolled: Boolean(enrollment),
    canEdit: Boolean(assignment),
  };
}

type Workspace = Awaited<ReturnType<typeof courseWorkspace>>;
type PendingVersion = { version: null };

async function latestPublication({ principal, course }: Workspace) {
  const { data, error } = await principal.client
    .from("course_versions")
    .select("number, title, outline")
    .eq("course_id", course.id)
    .order("number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Could not load the course version.");
  if (!data) return null;
  const outline = parseOutline(data.outline);
  if (!outline) throw new Error("Could not read the published outline.");
  return { number: data.number, title: data.title, outline };
}

function sanitizeStudentActivities(activities: StudentActivity[] | undefined): StudentActivity[] {
  if (!Array.isArray(activities)) return [];
  return activities.map((activity) => ({
    id: activity.id,
    title: activity.title,
    kind: activity.kind,
    required: activity.required,
    completed: activity.completed,
    cycle: activity.cycle,
    progress: activity.progress,
    ...(activity.manual ? { manual: activity.manual, submissions: activity.submissions } : {}),
    ...(activity.evaluation ? { evaluation: activity.evaluation } : {}),
    ...(activity.kind === "lesson" ? {
      finishRequested: activity.finishRequested,
      finishMode: activity.finishMode,
      xp: activity.xp,
      exercises: activity.exercises,
    } : {}),
    ...(activity.coding
      ? {
          coding: {
            statement: activity.coding.statement,
            constraints: activity.coding.constraints,
            starter: activity.coding.starter,
            xp: activity.coding.xp,
            hasHint: activity.coding.hasHint,
            hintXpCost: activity.coding.hintXpCost,
            samples: activity.coding.samples.map(({ input, output }) => ({ input, output })),
          },
        }
      : {}),
    ...(activity.blocks ? { blocks: activity.blocks } : {}),
    ...(activity.assessment ? { assessment: stripAnswerKeys(activity.assessment) } : {}),
  }));
}

export async function courseMap(workspace: Workspace): Promise<PublishedMap | PendingVersion> {
  if (!workspace.enrolled) {
    const published = await latestPublication(workspace);
    return published
      ? {
          version: published.number,
          title: published.title,
          milestones: outlineMap(published.outline),
        }
      : { version: null };
  }
  const { data, error } = await workspace.principal.client.rpc("student_course", {
    p_course: workspace.course.id,
  });
  if (error) throw new Error("Could not load the course version.");
  if (!data) notFound();
  const raw = data as PublishedMap | PendingVersion;
  if (raw.version === null) return raw;
  return {
    title: raw.title,
    version: raw.version,
    completed: raw.completed,
    milestones: raw.milestones.map((milestone) => ({
      ...milestone,
      levels: milestone.levels.map((level) => ({
        ...level,
        activities: sanitizeStudentActivities(level.activities),
      })),
    })),
  };
}

export async function courseLevel(
  slug: string,
  level: string,
): Promise<PublishedLevel & { trackAttempts: boolean }> {
  const workspace = await courseWorkspace(slug);
  if (!isLevelId(level)) notFound();
  if (!workspace.enrolled) {
    const published = await latestPublication(workspace);
    const first = published?.outline[0]?.levels[0];
    if (!published || !first || first.id !== level) notFound();
    return {
      title: first.title,
      courseTitle: published.title,
      trackAttempts: false,
      version: published.number,
      activities: outlineMap(published.outline)[0]?.levels[0]?.activities ?? [],
    };
  }
  const { data, error } = await workspace.principal.client.rpc("student_course", {
    p_course: workspace.course.id,
    p_level: level,
  });
  if (error) throw new Error("Could not load the level.");
  if (!data) notFound();
  const parsed = data as PublishedLevel;
  return {
    ...parsed,
    trackAttempts: true,
    activities: sanitizeStudentActivities(parsed.activities),
  };
}

export type LibraryCourse = {
  slug: string;
  title: string;
  version: number | null;
  teaching: boolean;
};

export async function courseLibrary(principal: Principal) {
  const [enrolled, teaching] = await Promise.all([
    principal.roles.includes("student")
      ? principal.client.rpc("student_catalog")
      : Promise.resolve({ data: [], error: null }),
    principal.roles.includes("instructor") ? assignedCourses(principal) : Promise.resolve([]),
  ]);
  if (enrolled.error) throw new Error("Could not load the enrolled courses.");
  const bySlug = new Map<string, LibraryCourse>();
  for (const course of enrolled.data) bySlug.set(course.slug, { ...course, teaching: false });
  for (const course of teaching) {
    const existing = bySlug.get(course.slug);
    bySlug.set(course.slug, { ...(existing ?? course), teaching: true });
  }
  return [...bySlug.values()].sort((left, right) => left.title.localeCompare(right.title));
}
