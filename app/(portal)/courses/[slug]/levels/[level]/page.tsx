import Link from "next/link";
import { SampleActivities } from "@/components/level-map";
import { courseLevel } from "@/lib/courses/server";

export default async function StudentLevelPage({
  params,
}: PageProps<"/courses/[slug]/levels/[level]">) {
  const { slug, level } = await params;
  const published = await courseLevel(slug, level);
  return (
    <div className="lesson-layout">
      <nav className="course-breadcrumbs" aria-label="Course">
        <Link href={`/courses/${slug}`}>← {published.courseTitle}</Link>
      </nav>
      <header className="lesson-heading">
        <p className="course-kicker">Version {published.version}</p>
        <h1>{published.title}</h1>
      </header>
      <section className="panel">
        <h2>Level activities</h2>
        <p>Select a lesson or activity below to read and practice.</p>
        <SampleActivities
          slug={slug}
          levelId={level}
          activities={published.activities}
          trackAttempts={published.trackAttempts}
        />
      </section>
    </div>
  );
}
