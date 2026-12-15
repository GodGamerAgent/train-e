import { InstructorToken } from "@/components/instructor-token";
import { requireRole } from "@/lib/access/server";

export default async function InstructorTools() {
  await requireRole("instructor");
  return (
    <div className="lesson-layout workflow-panel">
      <h1>Instructor MCP connection</h1>
      <p>
        Use the Train-e address followed by <code>/api/mcp</code> as your MCP client’s HTTP
        endpoint. Add the token as an <code>Authorization: Bearer</code> header.
      </p>
      <p>
        Your client can create or edit drafts for your assigned courses. Open the preview and
        publish through Train-e.
      </p>
      <InstructorToken />
    </div>
  );
}
