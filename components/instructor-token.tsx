"use client";

import { useActionState } from "react";
import { configureInstructorTools } from "@/lib/mcp/instructor-actions";
import { Button } from "./ui";

export function InstructorToken() {
  const [result, action, pending] = useActionState(configureInstructorTools, { message: "" });
  return (
    <form className="panel workflow-panel" action={action}>
      <div className="workflow-actions">
        <Button type="submit" name="intent" value="generate" disabled={pending}>
          Generate or replace token
        </Button>
        <Button type="submit" name="intent" value="revoke" variant="secondary" disabled={pending}>
          Revoke token
        </Button>
      </div>
      {result.message && <p role="status">{result.message}</p>}
      {result.token && (
        <label className="field">
          Connection token
          <input className="input coding-text" readOnly value={result.token} />
        </label>
      )}
    </form>
  );
}
