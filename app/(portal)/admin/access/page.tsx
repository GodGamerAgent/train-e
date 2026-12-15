import type { Metadata } from "next";
import { AddAccessDialog, RemoveAccessDialog } from "@/components/access-forms";
import { AdminNav, AdminTable, PortalHeading } from "@/components/access-layout";
import { requireRole } from "@/lib/access/server";

export const metadata: Metadata = { title: "Course access" };

export default async function AdminCourseAccessPage() {
  const { client } = await requireRole("admin");
  const [courses, enrollments, assignments] = await Promise.all([
    client.from("courses").select("slug, title").order("title"),
    client
      .from("enrollments")
      .select(
        "student_id, course_id, course_version_id, members(email), courses!enrollments_course_id_fkey(title, slug)",
      )
      .order("student_id")
      .order("course_id"),
    client
      .from("instructor_assignments")
      .select("instructor_id, course_id, members(email), courses(title, slug)")
      .order("instructor_id")
      .order("course_id"),
  ]);
  if (courses.error || enrollments.error || assignments.error)
    throw new Error("Could not load course access.");
  const records = [
    ...enrollments.data.flatMap((entry) =>
      entry.members && entry.courses
        ? [
            {
              key: `student:${entry.student_id}:${entry.course_id}`,
              email: entry.members.email,
              ...entry.courses,
              scope: "student" as const,
              status: entry.course_version_id ? "Pinned" : "Awaiting publication",
            },
          ]
        : [],
    ),
    ...assignments.data.flatMap((entry) =>
      entry.members && entry.courses
        ? [
            {
              key: `instructor:${entry.instructor_id}:${entry.course_id}`,
              email: entry.members.email,
              ...entry.courses,
              scope: "instructor" as const,
              status: "Assigned",
            },
          ]
        : [],
    ),
  ].sort((left, right) => left.email.localeCompare(right.email));

  return (
    <>
      <PortalHeading
        title="Course access"
        description="Manage student enrollments and instructor assignments for each course."
      >
        <AdminNav page="access" />
      </PortalHeading>
      <section className="panel records-panel" aria-labelledby="grants-heading">
        <div className="section-heading">
          <div>
            <h2 id="grants-heading">Access records</h2>
            <p>{records.length} grants</p>
          </div>
          {courses.data.length > 0 && <AddAccessDialog courses={courses.data} />}
        </div>
        {records.length ? (
          <AdminTable title="Course access records">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Course</th>
                <th scope="col">Access type</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.key}>
                  <th scope="row">{record.email}</th>
                  <td>{record.title}</td>
                  <td>
                    {record.scope === "student" ? "Student enrollment" : "Instructor assignment"}
                  </td>
                  <td>{record.status}</td>
                  <td>
                    <RemoveAccessDialog entry={record} />
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        ) : (
          <p>No course access has been granted yet.</p>
        )}
      </section>
    </>
  );
}
