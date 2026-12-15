"use client";

import { useActionState } from "react";
import { importRoster, resendInvitation } from "@/lib/access/roster-actions";
import { Button } from "./ui";

export function RosterTools({ courses }: { courses: { id: string; title: string }[] }) {
  const [imported, importAction, importing] = useActionState(importRoster, { message: "" });
  const [resent, resendAction, sending] = useActionState(resendInvitation, { message: "" });
  return (
    <div className="workflow-panel">
      <form className="panel workflow-panel" action={importAction}>
        <h2>Import student roster</h2>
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
          One-column CSV
          <input className="input" type="file" accept=".csv,text/csv" name="rosterFile" />
        </label>
        <label className="field">
          Or paste one email per line
          <textarea className="input" name="roster" rows={5} maxLength={16000} />
        </label>
        <Button type="submit" disabled={importing || !courses.length}>
          Invite and enroll
        </Button>
        {imported.message && <p role="status">{imported.message}</p>}
        {imported.rows && (
          <ul>
            {imported.rows.map(({ email, status }) => (
              <li key={email} className="workflow-text">
                {email} · {status}
              </li>
            ))}
          </ul>
        )}
      </form>
      <form className="panel workflow-panel" action={resendAction}>
        <h2>Resend pending invitation</h2>
        <label className="field">
          College email
          <input className="input" type="email" required name="email" />
        </label>
        <Button type="submit" disabled={sending}>
          Resend invitation
        </Button>
        {resent.message && <p role="status">{resent.message}</p>}
      </form>
    </div>
  );
}
