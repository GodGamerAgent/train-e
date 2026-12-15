"use client";

import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { reviewAssignment, submitAssignment } from "@/lib/courses/assignment-actions";
import type { Activity, AssignmentSubmission, ManualAssignment } from "@/lib/courses/outline";
import { Button, Status } from "./ui";

const assignmentStatus = {
  pending: "Waiting for instructor review",
  changes_requested: "Changes requested",
  approved: "Approved",
};

export function ManualAssignmentEditor({
  activity,
  onChange,
}: {
  activity: Activity;
  onChange: (activity: Activity) => void;
}) {
  if (!activity.manual) return null;
  const manual = activity.manual;
  return (
    <section className="panel workflow-panel" aria-label="Manual assignment editor">
      <label className="field">
        Assignment title
        <input
          className="input"
          value={activity.title}
          onChange={(event) => onChange({ ...activity, title: event.target.value })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={activity.required}
          onChange={(event) => onChange({ ...activity, required: event.target.checked })}
        />{" "}
        Required
      </label>
      <label className="field">
        Brief
        <textarea
          className="input"
          rows={5}
          maxLength={8000}
          value={manual.brief}
          onChange={(event) =>
            onChange({ ...activity, manual: { ...manual, brief: event.target.value } })
          }
        />
      </label>
      <label className="field">
        Rubric
        <textarea
          className="input"
          rows={5}
          maxLength={8000}
          value={manual.rubric}
          onChange={(event) =>
            onChange({ ...activity, manual: { ...manual, rubric: event.target.value } })
          }
        />
      </label>
      <label className="field">
        XP on approval
        <input
          className="input"
          type="number"
          min={0}
          max={1000}
          value={manual.xp}
          onChange={(event) =>
            onChange({
              ...activity,
              manual: {
                ...manual,
                xp: Math.max(0, Math.min(1000, Math.trunc(event.target.valueAsNumber || 0))),
              },
            })
          }
        />
      </label>
    </section>
  );
}

export function ManualAssignmentView({
  manual,
  submissions = [],
  slug,
  level,
  activity,
  enrolled,
  cycle = 1,
}: {
  manual: ManualAssignment;
  submissions?: AssignmentSubmission[];
  slug: string;
  level: string;
  activity: string;
  enrolled: boolean;
  cycle?: number;
}) {
  const router = useRouter();
  const [evidence, setEvidence] = useState("");
  const [repository, setRepository] = useState("");
  const [localHistory, setLocalHistory] = useState<AssignmentSubmission[]>();
  const retry = useRef<{ id: string; evidence: string; repository: string } | null>(null);
  const history =
    localHistory && localHistory[0]?.submitted_at > (submissions[0]?.submitted_at ?? "")
      ? localHistory
      : submissions;
  const current = history.find((item) => item.cycle === cycle);
  const [message, submit, pending] = useActionState(async () => {
    if (!evidence.trim() && !repository.trim()) return "Enter evidence or a repository link.";
    if (retry.current?.evidence !== evidence || retry.current.repository !== repository) {
      retry.current = { id: crypto.randomUUID(), evidence, repository };
    }
    const updated = await submitAssignment(
      slug,
      level,
      activity,
      retry.current.id,
      evidence,
      repository,
    );
    if (!updated) return "Could not submit your work. Check the details and try again.";
    retry.current = null;
    setLocalHistory(updated);
    setEvidence("");
    setRepository("");
    router.refresh();
    return "Work submitted.";
  }, "");
  return (
    <section className="workflow-panel" aria-label="Manual assignment">
      <h2>Brief</h2>
      <p className="workflow-text">{manual.brief}</p>
      <h2>Rubric</h2>
      <p className="workflow-text">{manual.rubric}</p>
      <p>{manual.xp} XP on approval</p>
      {current && (
        <Status tone={current.status === "approved" ? "success" : "pending"}>
          {assignmentStatus[current.status]}
        </Status>
      )}
      {enrolled && (!current || current.status === "changes_requested") && (
        <form action={submit} className="workflow-panel">
          <label className="field">
            Evidence
            <textarea
              className="input"
              maxLength={8000}
              value={evidence}
              onChange={(event) => setEvidence(event.target.value)}
            />
          </label>
          <label className="field">
            Repository link
            <input
              className="input"
              type="url"
              maxLength={2048}
              value={repository}
              onChange={(event) => setRepository(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={pending}>
            {current ? "Resubmit assignment" : "Submit assignment"}
          </Button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      {history.length > 0 && (
        <details open>
          <summary>Submission history</summary>
          <ol className="workflow-panel">
            {history.map((submission) => (
              <li key={submission.id}>
                <strong>
                  {assignmentStatus[submission.status]}
                  {submission.cycle !== cycle && ` · Milestone attempt ${submission.cycle}`}
                </strong>
                <p className="workflow-text">{submission.evidence}</p>
                {submission.repository && (
                  <a href={submission.repository} rel="noreferrer" target="_blank">
                    Open submitted link
                  </a>
                )}
                {submission.feedback && <p className="workflow-text">{submission.feedback}</p>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

export function AssignmentReviewForm({ slug, id }: { slug: string; id: string }) {
  const [message, action, pending] = useActionState(reviewAssignment.bind(null, slug, id), "");
  return (
    <form className="workflow-panel" action={action}>
      <label className="field">
        Feedback
        <textarea className="input" name="feedback" maxLength={8000} />
      </label>
      <div className="workflow-actions">
        <Button type="submit" name="decision" value="approved" disabled={pending}>
          Approve
        </Button>
        <Button
          type="submit"
          name="decision"
          value="changes_requested"
          variant="secondary"
          disabled={pending}
        >
          Request changes
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
