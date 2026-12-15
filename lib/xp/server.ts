import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/access/database.types";

export type XpAwardRecord = {
  id: string;
  courseId: string;
  courseTitle: string;
  activityId: string;
  activityTitle: string;
  sourceKind: "assessment" | "coding" | "lesson" | "assignment" | "test";
  xp: number;
  hintXpDeduction: number;
  awardedAt: string;
};

export type StudentXpLedger = {
  totalXp: number;
  awards: XpAwardRecord[];
  older?: string;
  error?: string;
};

export async function loadStudentXpLedger(
  client: SupabaseClient<Database>,
  before?: string,
): Promise<StudentXpLedger> {
  type AwardRow = Database["public"]["Tables"]["xp_awards"]["Row"];
  const { data, error } = await client.rpc("student_xp_history", { p_before: before });

  if (error || !data) {
    return {
      totalXp: 0,
      awards: [],
      error: "XP history is temporarily unavailable.",
    };
  }

  const page = data as { totalXp: number; awards: AwardRow[]; hasOlder: boolean };
  const awards: XpAwardRecord[] = page.awards.map((row) => ({
    id: row.id,
    courseId: row.course_id,
    courseTitle: row.course_title,
    activityId: row.activity_id,
    activityTitle: row.activity_title,
    sourceKind: row.source_kind === "coding" || row.source_kind === "lesson" || row.source_kind === "assignment" || row.source_kind === "test" ? row.source_kind : "assessment",
    xp: row.xp,
    hintXpDeduction: row.hint_xp_deduction,
    awardedAt: row.awarded_at,
  }));

  return {
    totalXp: page.totalXp,
    awards,
    older: page.hasOlder ? awards.at(-1)?.id : undefined,
  };
}
