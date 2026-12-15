import { InterviewForm, InterviewNotice } from "@/components/interviews";
import { requireRole } from "@/lib/access/server";
import type { MilestoneInterview } from "@/lib/courses/outline";

type Request = MilestoneInterview & {
  email: string;
  course: string;
  milestone: string;
  held: boolean;
};

export default async function Interviews() {
  const { client } = await requireRole("interviewer");
  const { data, error } = await client.rpc("interview_queue", {});
  if (error) throw new Error("Could not load assigned interviews.");
  const queue = Array.isArray(data) ? (data as Request[]) : [];
  return (
    <div className="lesson-layout workflow-panel">
      <h1>Assigned interviews</h1>
      {!queue.length && <p>No interviews assigned yet.</p>}
      {queue.map((interview) => (
        <article className="panel workflow-panel" key={interview.id}>
          <h2>{interview.milestone}</h2>
          <p>
            {interview.course} · {interview.email} · Attempt {interview.cycle}
          </p>
          <InterviewNotice interviews={[interview]} />
          {interview.held ? (
            <p>Waiting for an earlier milestone repeat.</p>
          ) : (
            interview.state === "pending" && (
              <InterviewForm key={interview.scheduledAt ?? interview.id} interview={interview} />
            )
          )}
        </article>
      ))}
    </div>
  );
}
