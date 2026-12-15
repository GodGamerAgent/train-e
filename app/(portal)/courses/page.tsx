import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CourseCover } from "@/components/course-cover";
import { requirePrincipal } from "@/lib/access/server";
import { courseLibrary } from "@/lib/courses/server";

export const metadata: Metadata = { title: "My courses" };

export default async function CourseLibraryPage() {
  const principal = await requirePrincipal();
  const teacher = principal.roles.includes("instructor");
  if (!teacher && !principal.roles.includes("student")) notFound();
  const courses = await courseLibrary(principal);
  return (
    <div className="learning-library">
      <header className="library-heading">
        <h1>My courses</h1>
        <p>Open a course to explore its milestones and levels.</p>
      </header>
      {courses.length === 0 ? (
        <p className="panel portal-empty">
          {teacher
            ? "You don’t have any course assignments yet."
            : "You aren’t enrolled in any courses yet."}
        </p>
      ) : (
        <ul className="library-list">
          {courses.map((course) => (
            <li className="library-card" key={course.slug}>
              <div className="library-card-cover">
                <CourseCover slug={course.slug} sizes="(min-width: 1000px) 380px, 85vw" />
              </div>
              <div className="library-card-copy">
                <div className="library-card-meta">
                  <span>
                    {course.version ? `Version ${course.version}` : "Awaiting publication"}
                  </span>
                  {course.teaching && <span>Teaching</span>}
                </div>
                <h2>
                  <Link href={`/courses/${course.slug}`}>{course.title}</Link>
                </h2>
              </div>
              <span className="library-card-arrow" aria-hidden="true">
                ↗
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
