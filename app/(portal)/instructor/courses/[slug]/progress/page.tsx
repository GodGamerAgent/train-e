import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminTable } from "@/components/access-layout";
import { requirePrincipal, scopedCourse } from "@/lib/access/server";
import { isCourseSlug } from "@/lib/access/forms";

type Progress = {
  email: string;
  version: number | null;
  levels: number;
  completed: number;
  interviews: number;
  reviews: number;
};

export default async function CourseProgress({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { slug } = await params;
  if (!isCourseSlug(slug)) notFound();
  const principal = await requirePrincipal();
  const canAdmin = principal.roles.includes("admin");
  const course = canAdmin
    ? (await principal.client.from("courses").select("id,title").eq("slug", slug).maybeSingle())
        .data
    : await scopedCourse(principal, "instructor", slug);
  if (!course) notFound();
  const number = Number((await searchParams).page ?? 1);
  const page = Number.isSafeInteger(number) && number > 0 && number < 100000 ? number : 1;
  const { data, error } = await principal.client.rpc("course_progress_report", {
    p_course: course.id,
    p_offset: (page - 1) * 50,
  });
  if (error) throw new Error("Could not load the progress report.");
  const rows = Array.isArray(data) ? (data as Progress[]) : [];
  return (
    <div className="lesson-layout workflow-panel">
      <Link href={canAdmin ? "/admin/operations" : `/courses/${slug}`}>Back</Link>
      <h1>{course.title} progress</h1>
      {!rows.length ? (
        <p>No enrollments on this page.</p>
      ) : (
        <AdminTable title="Student progress">
          <thead>
            <tr>
              <th>Student</th>
              <th>Version</th>
              <th>Levels completed</th>
              <th>Open interviews</th>
              <th>Pending reviews</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.email}>
                <th scope="row">{row.email}</th>
                <td>{row.version ?? "Unpublished"}</td>
                <td>
                  {row.completed} / {row.levels}
                </td>
                <td>{row.interviews}</td>
                <td>{row.reviews}</td>
              </tr>
            ))}
          </tbody>
        </AdminTable>
      )}
      <nav className="workflow-actions" aria-label="Progress pages">
        {page > 1 && <Link href={`?page=${page - 1}`}>Previous</Link>}
        {rows.length === 50 && <Link href={`?page=${page + 1}`}>Next</Link>}
      </nav>
    </div>
  );
}
