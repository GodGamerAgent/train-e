# Train-e progress tracker

Updated 15 December 2026. Continue in project order and update this file after each step. The user asked for implementation and verification to continue without per-step approvals.

## Current work

| Item | Status | Scope |
| --- | --- | --- |
| Steps 01–08 | Implemented | Local account and course flows, assessments, code judge, XP ledger, and sandboxed lesson renderer. |
| Coding scripts | Implemented | Teachers can author a JavaScript judge script in course coding problems. Published scripts run during custom Run, sample runs, and Submit. |
| Step 09 and train course map | Implemented | A winding rail route shows each enrolled student's progress. Lessons can attach exercises, award XP, and finish through a button or the interactive lesson bridge. |
| Step 10 | Verified | Manual submission, instructor feedback, resubmission, approval, XP, and next-level gate. |
| Steps 11–12 | Verified | Mixed grading, deadline submission after 60 seconds, late-change rejection, and test attempt limit. |
| Steps 13–15 | Verified | Level holds, interview access, scheduling, concurrent-safe repeats, restored later work, and one-time XP. |
| Step 16 | Verified locally | Instructor MCP draft tools, separate quiz and coding XP, preview, assignment scope, revision checks, and token revocation. |
| Step 17 | Verified locally | Roster, invitation resend, progress and review views, operation logs, two-milestone pilot, production-preview checks, and local backup restore. |

## Workspace and verification

- All 23 migrations through `20261216001000_evaluation_hints.sql` are applied locally. Run `npm run db:migrate` before starting an upgraded instance.
- Lint, TypeScript, and the production build passed. A local production preview accepted sign-in for all four pilot roles and served the interactive lesson renderer from its separate origin.
- All 37 automated checks passed across the core, authentication, and access suites. The access suite exercised submission and review, grading and hint deductions, a real test deadline, fresh work after a failed interview, restored later work, instructor MCP, and roster operations.
- The local JavaScript judge uses the existing worker. Other languages use Judge0 and need a configured endpoint. Interactive lessons use the separate renderer on port 3001. [Local setup](README.md)
- Stop the background judge before running the access tests. The fixtures run the judge one job at a time to verify pending and completed states. Use the local MCP connector or set `TRAIN_E_MCP_CONNECTOR_MODE=local-fixture` and `TRAIN_E_MCP_CONNECTOR_URL=` for the test run.
- The local workspace has no Git checkout metadata. Work is in the files in this directory.

## Pilot handoff

Run the [pilot rehearsal](docs/runbooks/pilot.md) with the separate `full-stack-development-pilot` draft. The local restore loaded Auth members, the pilot course, and migration history and retained the tested function grants. Hosted staging and the institution's chosen external MCP client need a reachable destination and credentials. See the [roadmap](Prompt.md) and the [implementation plan](Implemenation%20Plan.md).
