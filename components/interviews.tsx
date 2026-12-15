"use client";

import { useActionState } from "react";
import { assignInterviewer, updateInterview } from "@/lib/courses/interview-actions";
import type { MilestoneInterview } from "@/lib/courses/outline";
import { Button, Status } from "./ui";

const labels = {
  working: "Repeat in progress",
  pending: "Interview required",
  passed: "Interview passed",
  failed: "Interview repeat required",
};

export function InterviewNotice({ interviews }: { interviews?: MilestoneInterview[] }) {
  const current = interviews?.[0];
  if (!current) return null;
  return (
    <div className="workflow-panel interview-notice">
      <Status tone={current.state === "passed" ? "success" : "pending"}>
        {labels[current.state]}
      </Status>
      {current.state === "working" && (
        <p>
          Complete this milestone again to request your repeat interview. Your later work is saved.
        </p>
      )}
      {current.state === "pending" && !current.scheduledAt && (
        <p>An interviewer will add meeting details here.</p>
      )}
      {current.scheduledAt && (
        <p>
          <time dateTime={current.scheduledAt}>
            {current.scheduledAt.slice(0, 16).replace("T", " ")} UTC
          </time>{" "}
          · {current.meeting}
        </p>
      )}
      {current.feedback && <p className="workflow-text">{current.feedback}</p>}
      {interviews.length > 1 && (
        <details>
          <summary>Interview history</summary>
          <ol>
            {interviews.slice(1).map((interview) => (
              <li key={interview.id}>
                <strong>
                  Attempt {interview.cycle} · {labels[interview.state]}
                </strong>
                {interview.feedback && <p className="workflow-text">{interview.feedback}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

export function InterviewForm({ interview }: { interview: MilestoneInterview }) {
  const [message, action, pending] = useActionState(updateInterview.bind(null, interview.id), "");
  return (
    <form className="workflow-panel" action={action}>
      <label className="field">
        Meeting time (UTC)
        <input
          className="input"
          name="scheduled"
          type="datetime-local"
          defaultValue={interview.scheduledAt?.slice(0, 16)}
        />
      </label>
      <label className="field">
        Meeting details
        <textarea
          className="input"
          name="meeting"
          maxLength={1000}
          defaultValue={interview.meeting ?? ""}
        />
      </label>
      <Button type="submit" name="intent" value="schedule" variant="secondary" disabled={pending}>
        Save meeting
      </Button>
      <label className="field">
        Student feedback
        <textarea className="input" name="feedback" maxLength={8000} />
      </label>
      <div className="workflow-actions">
        <Button type="submit" name="intent" value="pass" disabled={pending}>
          Record pass
        </Button>
        <Button type="submit" name="intent" value="fail" variant="secondary" disabled={pending}>
          Require a repeat
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

export function InterviewAssignmentForm({
  courses,
  interviewers,
}: {
  courses: { id: string; title: string }[];
  interviewers: { id: string; email: string }[];
}) {
  const [message, action, pending] = useActionState(assignInterviewer, "");
  return (
    <form className="panel workflow-panel" action={action}>
      <label className="field">
        Course
        <select className="input" name="course" required defaultValue="">
          <option value="">Select course</option>
          {courses.map(({ id, title }) => (
            <option value={id} key={id}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Interviewer
        <select className="input" name="interviewer" required defaultValue="">
          <option value="">Select interviewer</option>
          {interviewers.map(({ id, email }) => (
            <option value={id} key={id}>
              {email}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" disabled={pending || !courses.length || !interviewers.length}>
        Assign interviewer
      </Button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
