# Architecture

## Step 01 application

Train-e starts as a single Next.js App Router application. The [root layout](../app/layout.tsx) owns the landmark structure, skip link, responsive viewport settings, and shared stylesheet. The [homepage](../app/page.tsx) links to the component preview under the development server. A server-side environment check makes the [preview route](../app/dev/components/page.tsx) return 404 from a production build.

Shared [UI primitives](../components/ui.tsx) implement buttons, form fields, status indicators, and dialogs. Global [CSS tokens](../app/globals.css) centralize the required colors, focus ring, sizing, and surfaces. Native buttons, inputs, and dialogs provide baseline keyboard behavior. The dialog stays mounted so a dismissed draft is available when it reopens. The [client demo](../app/dev/components/component-demos.tsx) owns temporary form state. The page renders static [fixtures](../app/dev/components/fixtures.ts) for the palette and responsive content examples, making each new page load repeatable.

Submitting either preview form updates only the current page. The development route is accessible without a role and contains static sample data.

## Step 02 identity boundary

Supabase Auth owns account records, password hashing, email link expiry and redemption, and session issuance. Its managed PostgreSQL schema is initialized by the local stack. Train-e renders the [auth forms](../components/auth-forms.tsx) and invokes Supabase from [server actions](../lib/auth/actions.ts) using its publishable key. The [shared validation rules](../lib/auth/forms.ts) power live feedback and validate on the server before a link is redeemed or a password is updated.

The [cookie adapter](../lib/auth/client.ts) stores normal sign-in sessions in HTTP-only, `SameSite=Lax` cookies. The site origin controls whether cookies are `Secure`. The [Next.js proxy](../proxy.ts) refreshes ordinary sessions on protected account and workspace routes and forwards cache and cookie headers. The [account page](../app/account/page.tsx) independently calls `getUser()` before showing account details.

The [invitation template](../supabase/templates/invite.html) and [recovery template](../supabase/templates/recovery.html) put the provider token in the URL fragment, which browsers omit from GET requests. Submitting a valid password form exchanges the token. A path-scoped HTTP-only cookie keyed to the link lets that browser retry a rejected password update for up to ten minutes. The normal login cookie has a separate name and cannot use this temporary session. A successful password change clears both cookie scopes in the browser, revokes the temporary provider session, and returns the user to sign-in.

## Step 03 course authorization

The [access migration](../supabase/migrations/20261207000100_access_management.sql) backfills members from existing Supabase accounts and synchronizes future emails through an Auth trigger. `member_roles` supports several roles per member. `enrollments` and `instructor_assignments` store independent grants keyed by member and course. A grant confers access only while the member holds its matching role. Removing a role leaves any separate grants on record. Administrators can remove either type of grant directly.

The [shared access service](../lib/access/server.ts) verifies the Supabase session, current role, and route-specific course grant. The [server actions](../lib/access/actions.ts) perform their own checks on every submission. Database [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) rechecks permissions using the caller’s user token for Data API requests. The data API excludes the private schema containing RLS helper functions. Only the authorized invitation action and the local provisioning and seed commands use the privileged key.

## Step 04 drafts, publication, and student reads

The [publishing migration](../supabase/migrations/20261207000200_course_publishing.sql) stores the ordered outline in the course’s draft row as JSONB. Stable IDs identify milestones, levels, and activities across edits. Saving checks the expected draft revision so a stale browser cannot overwrite a newer edit. Publishing copies the validated draft into `course_versions` and updates the course’s latest-version pointer in one transaction. A course row lock serializes publishing and enrollment. Publishing the same saved revision again returns the existing version.

Enrollment records point to a snapshot of their own course. New enrollments receive the current published version and pre-publication enrollments receive the first published version. Later releases leave previous enrollment pointers in place. PostgreSQL composite foreign keys prevent cross-course version pointers.

The [course services](../lib/courses/server.ts) verify the current role and course assignment. Only assigned instructors can read draft and snapshot rows. Student RPCs verify the current student’s enrollment and emit catalog metadata, level map metadata, or the sample activities for the open level. The same database function denies locked-level payloads when called directly through the Data API. Step 04 opens the first level and leaves later levels locked until the progression workflow in Step 13.

The [shared course workspace](../components/course-workspace.tsx) and [editable sidebar](../components/course-sidebar.tsx) serve both students and assigned instructors on `/courses/[slug]`. On desktop widths the sidebar remains visible beside the main canvas; on narrow screens it collapses behind a **Course outline** toggle. The [editor](../components/course-editor.tsx) holds unsaved outline, lesson-block, and assessment changes in React state, rendering live updates immediately while keeping **Edit course**, **View course**, **Save draft**, and **Publish** on the same page.

## Lesson builder, quiz authoring, and MCP connector

The [lesson builder migration](../supabase/migrations/20261207000300_lesson_builder.sql) extends the outline schema to validate ordered lesson blocks (`heading`, `text`, `list`, `image`, `callout`, `table`, `divider`, `code`, `markdown`, `html`) and interactive assessments (`multiple_choice`, `multiple_select`, `short_answer`, `written_response`) across `quiz`, `problem_set`, `practice`, `assignment`, and `test` activities.

- **Visual and Raw editing**: [`components/lesson-canvas.tsx`](../components/lesson-canvas.tsx) lets teachers author structured visual blocks or switch to **Raw** (with **Copy source**) to mix Markdown and HTML in ordered blocks. [`lib/courses/content.ts`](../lib/courses/content.ts) preserves hand-written Markdown and HTML blocks verbatim when switching back to Visual mode. [`lib/courses/html-sanitize.ts`](../lib/courses/html-sanitize.ts) and [`components/lesson-renderer.tsx`](../components/lesson-renderer.tsx) render HTML exclusively through a strict tag and attribute allowlist as React elements (no raw HTML injection).
- **Answer-key privacy and server grading**: `train_e_private.student_safe_assessment` strips `correctOptionIds`, `acceptedAnswers`, `rubric`, and pre-submission `explanation` fields inside PostgreSQL before `public.student_course` returns open-level activities, and [`lib/courses/server.ts`](../lib/courses/server.ts) applies the same projection again in TypeScript. Students check answers through [`gradePublishedActivity`](../lib/courses/actions.ts) and `public.student_grade_activity`, keeping answer keys strictly server-side. Teachers can try draft questions before publishing via **Preview as student** inside [`components/assessment-canvas.tsx`](../components/assessment-canvas.tsx).
- **MCP Connector**: [`lib/mcp/connector.ts`](../lib/mcp/connector.ts) and [`lib/courses/mcp-actions.ts`](../lib/courses/mcp-actions.ts) enforce the same instructor assignment checks and content validators before returning proposed blocks or questions to [`components/mcp-connector-panel.tsx`](../components/mcp-connector-panel.tsx) for teacher review (**Apply to draft** or **Discard**). A standalone local MCP JSON-RPC 2.0 server is provided in [`scripts/mcp-lesson-server.mjs`](../scripts/mcp-lesson-server.mjs).

## Step 05 quiz attempts

The [attempt migration](../supabase/migrations/20261208000100_quiz_attempts.sql) stores student answers and the graded result atomically against the enrollment’s immutable version. The grading RPC locks the enrollment while submitting and uses a student-scoped attempt ID to make retries safe. Authenticated clients have no direct table grants. The history RPC rechecks the student role, current enrollment, pinned version, open level, and activity, and returns only scores and released feedback. Teacher previews calculate results separately without creating attempts.

## Step 06 coding queue

The [coding migration](../supabase/migrations/20261208000300_coding_judge.sql) pins each student job to the authorized published activity. Protected worker RPCs retrieve the cases and apply verdicts only for the active lease. Publication exposes sample cases and hides grading cases. The worker runs student code in a bounded QuickJS WebAssembly context inside a separate process. Hidden-run output stays inside the worker. [Coding workflow and limits](features/coding-problems.md)

## Coding workbench

The [workbench feature](../features/code-workbench/) shares UI and execution across standalone questions and versioned course activities. Monaco is the default editor with an automatic textarea fallback if Monaco fails to load. The desktop course outline uses a single manual collapse/expand control and opens as a floating hover overlay when collapsed without resizing the coding panes. Course grading retains the student-specific queue and first-submission XP rules. The question bank stores administrator-authored definitions in PostgreSQL and uses separate public and admin projections. Execution is delegated through the [Judge0 and local adapter](../features/code-workbench/services/judge.mjs). Python trace replay passes only the submitted source and learner input to the configured judge. The browser receives bounded snapshots after execution. [Workbench setup](features/code-workbench.md)

## Step 07 XP ledger

The [XP ledger migration](../supabase/migrations/20261208000600_xp_ledger.sql) adds `public.xp_awards` with a unique constraint on `(student_id, course_version_id, activity_id, reward_key)` and row-level security restricting reads to each student's own rows (with no direct client writes). Awards are recorded atomically server-side when `public.student_grade_activity`, `public.finish_coding_job`, or `public.finish_workbench_job` finalizes an eligible first submission with positive XP after teacher-configured hint deductions. Existing eligible first submissions saved prior to Step 07 are idempotently backfilled during migration. [XP ledger details](features/xp-ledger.md)

## Step 08 interactive lessons

Interactive blocks carry HTML, CSS, and JavaScript inside the versioned course outline. The same sandboxed iframe renders teacher drafts and authorized pinned publications. A cookieless Node service hosts the frame shell and receives source in the browser. The service has no database dependency. [Interactive lessons](features/interactive-lessons.md)

## Planned boundaries

Sandboxed custom lesson frames (Step 08), embedded activities (Step 09), manual and auto-graded assignments (Steps 10–11), timed tests (Step 12), level unlocking (Step 13), and human milestone interviews (Steps 14–15) will build on these shared server services as described in the [implementation plan](../Implemenation%20Plan.md).

## Published work and progression

Manual submissions store a separate revision per resubmission and record one review against that revision. Graded assignments and tests keep quiz answers and code in an attempt row. The worker submits saved timed work and leases the isolated coding jobs. The score finalizes after required grading completes. The XP ledger keeps its unique published reward key independently of grading and progress. [Assignments and tests](features/assignments-and-tests.md)

Levels, protected routes, and grading operations share the same open-level database check. Interview repeats move the affected milestone to a new cycle. Lesson, quiz, coding, assignment, and test results keep their cycle. Later progress is held until the repeat is passed. This preserves historical work and prevents old results from opening a repeated level. [Progress and interviews](features/milestone-interviews.md)

The inbound instructor MCP route authenticates a separate revocable token, uses the same revision and authoring validation as the portal, and logs draft writes. Publishing remains a portal operation. Pilot administrators manage roster import, pending invitations, interviewer assignment, and scoped progress reports. [Instructor MCP](features/instructor-mcp.md) · [Pilot runbook](runbooks/pilot.md)
