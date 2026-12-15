# Instructor MCP drafting

In an instructor account, open **Account → Instructor MCP**. Generate a token and copy it into an HTTP-capable MCP client's Authorization header as `Bearer <token>`. The endpoint is the Train-e site address followed by `/api/mcp`. For a client running on the same computer, use `http://localhost:3000/api/mcp`. A remote client needs a reachable staging or production URL. The credential expires after 30 days. Generating a new token replaces the old one. Revoke the token when the integration is no longer used.

The server offers these tools.

| Tool | What it does |
| --- | --- |
| `list_editable_levels` | Lists assigned drafts, editable level IDs, and current draft revisions. |
| `get_course_draft` | Reads an assigned draft, including its current revision and the portal preview link. |
| `save_lesson_draft` | Saves HTML, CSS, and JavaScript, lesson XP, and the finish action in an existing or new lesson. |
| `attach_exercises` | Attaches quizzes or coding problems from the same level or creates new ones with separate XP and required settings. |

Before a write, read the current draft. Pass the returned revision with the level and lesson IDs. If another edit wins the race, reload the draft and reapply the intended changes. Open the preview in Train-e and use the portal to publish. Tool writes are recorded with the instructor, course, and resulting revision. The database keeps a digest of the token and rechecks the current instructor role and course assignment.

The [pilot integration test](../../tests/pilot.spec.ts) uses a local HTTP MCP client to discover tools, save a scripted lesson, attach both exercise types, open the preview, verify assignment scope, and revoke the token. The [outbound draft-proposal connector](../runbooks/mcp-connector.md) is the separate route teachers can initiate from the lesson editor.
