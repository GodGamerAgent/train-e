import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { notFound, redirect } from "next/navigation";
import { requestAuth } from "../auth/client";
import type { Database } from "./database.types";
import { isCourseSlug, type Role } from "./forms";

type Client = SupabaseClient<Database>;
export type Principal = { id: string; client: Client; roles: Role[] };
export type ScopedCourse = { id: string; slug: string; title: string };

export async function memberRoles(client: Client, memberId: string) {
  const { data, error } = await client
    .from("member_roles")
    .select("role")
    .eq("member_id", memberId);
  if (error) throw new Error("Could not load account roles.");
  return data.map(({ role }) => role);
}

export async function currentPrincipal(writable = false): Promise<Principal | null> {
  const session = await requestAuth(writable);
  if (!session?.hasSession) return null;
  const {
    data: { user },
    error,
  } = await session.auth.getUser();
  if (error && (error.name === "AuthRetryableFetchError" || (error.status ?? 0) >= 500)) {
    throw new Error("Could not verify the account session.");
  }
  if (!user) return null;
  return { id: user.id, client: session.client, roles: await memberRoles(session.client, user.id) };
}

export async function requirePrincipal() {
  const principal = await currentPrincipal();
  if (!principal) redirect("/sign-in");
  return principal;
}

export async function requireRole(role: Role) {
  const principal = await requirePrincipal();
  if (!principal.roles.includes(role)) notFound();
  return principal;
}

export async function scopedCourse(
  principal: Principal,
  scope: "student" | "instructor",
  slug: string,
): Promise<ScopedCourse | null> {
  if (!principal.roles.includes(scope) || !isCourseSlug(slug)) return null;
  const { data: course, error } = await principal.client
    .from("courses")
    .select("id, slug, title")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error("Could not load the course.");
  if (!course) return null;

  // Courses can be visible through multiple roles. Check the allocation for this route.
  const result =
    scope === "student"
      ? await principal.client
          .from("enrollments")
          .select("course_id")
          .eq("student_id", principal.id)
          .eq("course_id", course.id)
          .maybeSingle()
      : await principal.client
          .from("instructor_assignments")
          .select("course_id")
          .eq("instructor_id", principal.id)
          .eq("course_id", course.id)
          .maybeSingle();
  if (result.error) throw new Error("Could not verify course access.");
  return result.data ? course : null;
}

export async function assignedCourses(principal: Principal) {
  const result = await principal.client
    .from("instructor_assignments")
    .select(
      "courses(title, slug, publication:course_versions!courses_id_published_version_id_fkey(number, title))",
    )
    .eq("instructor_id", principal.id);
  if (result.error) throw new Error("Could not load assigned courses.");
  return result.data.flatMap(({ courses }) =>
    courses
      ? [
          {
            slug: courses.slug,
            title: courses.publication?.title ?? courses.title,
            version: courses.publication?.number ?? null,
          },
        ]
      : [],
  );
}
