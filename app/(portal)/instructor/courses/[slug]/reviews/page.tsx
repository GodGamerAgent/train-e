import Link from "next/link";
import { notFound } from "next/navigation";
import { AssignmentReviewForm } from "@/components/manual-assignment";
import { requireRole, scopedCourse } from "@/lib/access/server";
import type { AssignmentSubmission } from "@/lib/courses/outline";

type Review = AssignmentSubmission & { email: string; title: string; rubric: string };
const statusLabels = {
  pending: "Needs review",
  approved: "Approved",
  changes_requested: "Changes requested",
};

export default async function AssignmentReviews({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const principal = await requireRole("instructor");
  const course = await scopedCourse(principal, "instructor", slug);
  if (!course) notFound();
  const { data, error } = await principal.client.rpc("instructor_assignment_reviews", {
    p_course: course.id,
  });
  if (error) throw new Error("Could not load assignment reviews.");
  const reviews = Array.isArray(data) ? (data as Review[]) : [];
  return (
    <main className="lesson-layout workflow-panel">
      <Link href={`/courses/${slug}`}>Back to {course.title}</Link>
      <h1>Assignment reviews</h1>
      {!reviews.length && <p>No submissions yet.</p>}
      {reviews.map((review) => (
        <article className="panel workflow-panel" key={review.id}>
          <h2>{review.title}</h2>
          <p>
            {review.email} · {statusLabels[review.status]}
          </p>
          <details>
            <summary>Rubric</summary>
            <p className="workflow-text">{review.rubric}</p>
          </details>
          {review.evidence && <p className="workflow-text">{review.evidence}</p>}
          {review.repository && (
            <a href={review.repository} target="_blank" rel="noreferrer">
              Open submitted link
            </a>
          )}
          {review.feedback && <p className="workflow-text">{review.feedback}</p>}
          {review.status === "pending" && <AssignmentReviewForm slug={slug} id={review.id} />}
        </article>
      ))}
    </main>
  );
}
