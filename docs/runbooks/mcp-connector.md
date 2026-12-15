# MCP Connector setup and runbook

Train-e lets assigned instructors generate or update lesson and assessment drafts through an approved Model Context Protocol (MCP) HTTP connector. Every proposal is validated on the Train-e server with the same instructor assignment checks, outline and block validators, and HTML allowlist sanitizer used for manual edits, and is placed in the lesson canvas for explicit teacher review (**Apply to draft** or **Discard**). The connector cannot publish directly or access unassigned courses.

## Configuration variables

Set these optional server-side environment variables in your local configuration or deployment secret store (never commit actual credentials):

| Variable | Purpose |
| --- | --- |
| `TRAIN_E_MCP_CONNECTOR_URL` | Approved MCP HTTP JSON-RPC 2.0 endpoint (for example, localhost port `4100` path `/mcp`) |
| `TRAIN_E_MCP_ALLOWED_HOSTS` | Comma-separated allowlist of hostnames Train-e may contact (defaults to `127.0.0.1,localhost,::1`) |
| `TRAIN_E_MCP_CONNECTOR_TOKEN` | Optional Bearer credential sent in the `Authorization` header |
| `TRAIN_E_MCP_CONNECTOR_MODE` | Override mode: `remote`, `local-fixture`, or `disabled` |

## Running the local MCP server

Train-e ships a runnable zero-dependency local MCP JSON-RPC 2.0 server in [`scripts/mcp-lesson-server.mjs`](../../scripts/mcp-lesson-server.mjs) implementing `initialize`, `tools/list`, and `tools/call` (`propose_lesson_draft` and `propose_assessment_draft`).

```sh
npm run mcp:start
```

Point `TRAIN_E_MCP_CONNECTOR_URL` to the printed local endpoint, ensure the host is included in `TRAIN_E_MCP_ALLOWED_HOSTS`, restart the Next.js server, and click **Refresh status** inside the **MCP Connector** panel on `/courses/[slug]?edit=1`. The status indicator will report **Connected**.

## Local development fixture mode

When `TRAIN_E_MCP_CONNECTOR_URL` is unset in non-production environments (or when `TRAIN_E_MCP_CONNECTOR_MODE` is set to `local-fixture`), Train-e exposes a clearly labeled **Local dev connector** fixture so instructors and maintainers can test the canvas proposal-and-review workflow without running an external process. In production builds with no configured endpoint, the UI displays **Setup required** and disables proposals until an approved endpoint is configured.

## Tool contract for approved MCP servers

An approved HTTP MCP server accepts JSON-RPC 2.0 `POST` requests supporting:

1. `initialize` — returns server info and `{ capabilities: { tools: {} } }`.
2. `tools/list` — lists `propose_lesson_draft` and/or `propose_assessment_draft`.
3. `tools/call` — returns `structuredContent` (or a JSON text content item) matching:
   - `propose_lesson_draft`: `{ summary: string, blocks: LessonBlock[] }`
   - `propose_assessment_draft`: `{ summary: string, assessment: AssessmentContent }`

All returned blocks and assessment questions pass through [`lib/courses/content.ts`](../../lib/courses/content.ts) before reaching the client. Invalid structures are rejected, and unsupported HTML tags or attributes are filtered by [`lib/courses/html-sanitize.ts`](../../lib/courses/html-sanitize.ts) with review warnings shown in the canvas.

## Troubleshooting

- **Blocked endpoint**: The hostname in `TRAIN_E_MCP_CONNECTOR_URL` is not in `TRAIN_E_MCP_ALLOWED_HOSTS`. Add the approved hostname and click **Refresh status**.
- **Disconnected**: Verify the MCP server process is running (`npm run mcp:start`) and reachable from the Next.js server process.
- **Permission denied**: Only authenticated instructors assigned to the current course can query connector status or request proposals ([`lib/courses/mcp-actions.ts`](../../lib/courses/mcp-actions.ts)).
