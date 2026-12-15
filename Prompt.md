# Train-e incremental implementation prompt

## Your role

Build Train-e, an internship training platform for our college. The first course is Full Stack Development. Instructors will design the curriculum, lessons, coding problems, assignments, and tests. Build the platform and a small two-milestone sample course so we can verify each workflow.

- **Student** — sign in, see assigned courses, complete activities, earn XP, and track milestone interviews.
- **Instructor** — author and publish assigned courses, review manual assignments, and create lesson drafts through MCP.
- **Interviewer** — view assigned interviews, add scheduling details, and record pass or fail with feedback.
- **Admin** — invite users, assign roles and course access, and manage enrollments.

A person may hold more than one role. Authorize every protected operation on the server using the role and the relevant course, enrollment, or interview assignment.

## How to work with me

1. Run exactly one numbered step per turn. Start at Step 01 unless I name another step. Stop after the selected step so I can test it.
2. Inspect the repository and current documentation first. Reuse existing working code. If the repository is empty, scaffold what the current step needs.
3. Make each step runnable and testable with repeatable local seed data. Give me the exact route, role, click sequence, and expected result for the manual check.
4. Run the relevant checks yourself. Add automated tests for rules that are easy to regress, especially authorization, duplicate XP, timer deadlines, level unlocking, and milestone resets.
5. Use local email capture and development accounts for verification. Keep secrets out of source control. Label any development fixture or simulated integration and identify the step that replaces it.
6. If an external service is unavailable, complete independent work in the selected step and identify the specific check that remains blocked.
7. End with what changed, the run commands, checks you ran and their results, manual verification instructions, links to the documentation you updated, and any remaining gaps. Wait for my approval before continuing.

## Mandatory documentation for every step

Documentation is part of the definition of done. Add or update it in the same change as the implementation. Document every technology the project uses and every implemented feature, workflow, service, or integration. Write for a maintainer who has the repository and no access to this chat.

| Location | What to maintain |
| --- | --- |
| `README.md` | Prerequisites, installation, environment setup, migrations, seeding, development and test commands, and links to further documentation. |
| `docs/README.md` | The documentation index. Link to the technology inventory, architecture, feature documentation, runbooks, and verification instructions. |
| `docs/technology.md` | Record each adopted runtime, framework, direct library, data store, external service, development tool, and test tool. Give its purpose, where the project uses it, supported version or pinning file, link to official documentation, and applicable local setup or maintenance notes. Group related dependencies when useful. Use the lockfile as the inventory for transitive dependencies. |
| `docs/architecture.md` | The app structure and boundaries. Update it when data flow, application boundaries, identity, publishing, grading, job processing, or deployment changes. Explain significant decisions and their trade-offs. |
| `docs/features/` | Document each implemented feature or workflow. Include user behavior, entry points, permissions, relevant code and data, state transitions, failures and retries, and verification. Link to related tests, schemas, routes, tool contracts, or examples. |
| `docs/runbooks/` | Document applicable setup, configuration, deployment, rollback, backup/restore, and troubleshooting. List environment variable names and purposes with safe examples. Keep actual secrets and private student data out of the repository. |

Use one page for closely related features. Link to authoritative code, schemas, configuration, and official documentation so details have a clear source of truth. Distinguish completed behavior from planned work, simulated integrations, and checks that could not run. For a documentation change to pass, verify that the relevant links resolve, commands match the repository, and the manual check yields the documented behavior. Report any checks you could not run.

## Technical baseline

If the repository is empty, use Next.js with TypeScript, PostgreSQL, and Supabase Auth. Start with one application and keep authorization, publishing, grading, XP, and progression in shared server-side services. Use database migrations and repeatable seeds. Verify that dependency versions suit the target environment and record the selected versions or pinning files.

Start with JavaScript and standard input/output for coding problems. Run student code through an isolated judge behind an adapter. Disable network access in the runner and enforce time, memory, and output limits. Render teacher-authored HTML/CSS/JS in a sandboxed browser frame served from a separate, cookieless origin.

Human interviews and server-enforced test rules are part of the MVP. AI mock interviews, the college’s Mac lockdown integration, streaks, and public leaderboards follow the core build. Ship personal XP and award history first.

## UI requirements for every step

- Use exactly `#0673F9` as the accent, `#000000` as the main background, and `#FFFFFF` for primary text. Use subtle near-black surfaces, readable secondary text, and contrast-checked button states. Centralize the theme in shared tokens and components.
- Build mobile-first and adapt continuously between viewport widths. Verify at 320, 375, 768, 1024, and 1440 px. Check portrait and landscape work where appropriate.
- On narrow screens, stack lesson content, the code editor, and results. Keep primary actions reachable. Show the level map as a readable vertical list with the same progress and lock information.
- Keep scrolling for long lines of code, wide tables, and embedded demos inside the relevant region. Prevent page-wide horizontal overflow. Keep dialogs usable on small screens and when the on-screen keyboard is open.
- Provide visible keyboard focus, semantic headings, labeled inputs, readable contrast, and usable touch targets. Use text or icons in addition to color for status.
- Implement relevant loading, empty, error, and success states. Preserve drafts and unsent work across recoverable errors. Test long titles, long code, and keyboard use in each step that adds UI.

## Product rules

### Accounts, course structure, and progression

Disable public registration at the provider and omit the signup page. An admin provisions accounts and emails a one-time password setup link to the college email address. Users then sign in with email and password and can request password recovery.

The content hierarchy is **Course → ordered milestones → ordered levels → activities**. Level 1 opens after enrollment. A later level requires completion of all required activities in the preceding level, subject to interview holds. Optional activities can award XP. Protect locked routes and API endpoints with the same server rule. Publish immutable course versions and pin each enrollment to its published version. Student views see authorized published content only.

### Lessons and assessment

- A lesson accepts HTML, CSS, and JS, plus attached quizzes and coding problems. The instructor can mark each embedded item required or optional and set its XP. The lesson is complete once the teacher-defined finish action occurs and all required embedded items pass, in either order.
- The lesson frame can request opening an attached activity and signal the finish point. It cannot write grades, XP, assignments, or progression. The server verifies activity results and completion.
- Standalone practice supports quizzes and coding. Coding problems expose sample tests and keep grading cases server-side.
- A manual assignment has a brief, a rubric, student evidence, and instructor review. Approval completes it. Changes requested enables resubmission. Start with text and repository links.
- An auto-graded assignment combines quiz and coding items. Its instructor-configured score and pass mark determine completion. Finalize only when required grading results are available.
- A test uses the same grading engines with server-enforced duration, attempt limits, saved answers and code, automatic submission at the deadline, and configurable result release. Withhold per-question results during the test. Allow sample runs only where the instructor enables them.

### XP

Instructors set non-negative integer XP for lesson completion, each embedded activity, standalone practice, assignments, and tests. Show the available total before publishing. Store grades, progression, and XP separately. For quizzes, coding problems, assignments, and tests, only the first full submission is eligible for XP. Retests are practice. Deduct teacher-configured hint costs from the XP earned on the affected question or problem. Award each published reward item once per student, including across retries, duplicate grading events, and milestone repeats. A manual assignment awards XP on approval. An auto-graded assignment or a test awards XP when the whole attempt passes. An embedded activity can award XP when it passes independently of the parent lesson award.

### Milestone interviews

Create one human interview request for each milestone attempt when its last required level is complete. Show an interview-required notice and scheduling details when available. Let the student start the next milestone while the interview is pending.

On pass, clear the interview requirement. On fail, start a new attempt at the first level of the affected milestone and temporarily hold later levels. Preserve earlier milestones, previous submissions, scores, feedback, XP, and later work. Restore later progress when the repeat interview is passed. Historical grades cannot complete a new attempt. Scope every grading, review, and interview result to its originating attempt so duplicate or late decisions cannot trigger another reset. Mark the course complete once every required level and milestone interview is passed.

# Development steps

## Step 01 — Project foundation and responsive design system

Scaffold the application. Set up theme tokens, layout, buttons, inputs, status indicators, and dialogs. Add a development component preview, local run instructions, and build, typecheck, and lint commands. Start the documentation index, technology inventory, and architecture overview.

**Manual check** — Open the preview at 320, 375, 768, 1024, and 1440 px. Verify the black, blue, and white theme, visible keyboard focus, readable content, and a dialog that fits without page-wide overflow.

## Step 02 — Invite-only authentication and recovery

Build sign-in, sign-out, first-time password setup, forgot-password, and reset-password. Disable public signup at the provider. Use local email capture, expiring single-use links, and a generic response to reset requests. Handle invalid or expired links.

**Manual check** — Provision a student through a development admin command. Open the invitation, set a password, sign in, sign out, and reset it. Verify the old password no longer works and a visitor cannot create an account.

## Step 03 — Permissions, staff management, and enrollments

Add role and assignment records, admin invitation and enrollment screens, instructor course assignments, and repeatable fixtures with two students. Protect both UI routes and server operations.

**Manual check** — Enroll Student A, then verify Student B cannot open the course directly. Check that an unassigned instructor cannot edit it and a student cannot use admin actions.

## Step 04 — Course editor, publishing, and catalog

Let instructors organize milestones and levels, preview drafts, and publish versions. Build the student catalog and responsive level map. Seed a minimal Full Stack Development course with two milestones and two levels in each. Use clearly identified sample activities until grading is connected.

**Manual check** — Publish and enroll. Verify Level 1 opens and the next level displays why it is locked. Add a level to a draft and confirm the enrolled student stays on the published version.

## Step 05 — Quiz authoring and grading

Build single-choice and multiple-select questions with points, feedback, server-side grading, preview, and attempt history. Use exact matching for multiple-select in the first release. Keep correct answers and unreleased feedback server-side.

**Manual check** — Submit one correct quiz and one with an extra option selected. Verify the score, feedback, and stored history match the settings.

## Step 06 — Coding problems and isolated judging

Build problem authoring with statements, constraints, starter code, samples, and hidden cases. Provide Run Samples and Submit. Queue jobs and persist verdicts. Distinguish pending, accepted, wrong answer, runtime error, time limit, and judge unavailable.

**Manual check** — Submit a correct solution, one that passes samples but fails hidden cases, and one that exceeds the time limit. Refresh a pending submission and confirm progress persists. Verify hidden cases are absent from student responses.

## Step 07 — XP ledger

Add instructor XP settings and server-side awards for available activities. Enforce a unique award per student and published reward item. Show student XP totals and history. Connect additional award events as assessment features ship.

**Manual check** — Pass a 15 XP problem twice and verify a single 15 XP award. Pass a different item and verify its award appears separately.

## Step 08 — Custom lesson editor and sandboxed preview

Build HTML/CSS/JS editing with paste and individual file uploads, draft saving, responsive preview, and publishing. Use the same sandboxed, separate-origin renderer in preview and student view. Keep platform navigation and controls outside the frame.

**Manual check** — Publish a lesson with a styled button that changes text. Verify the behavior on desktop and mobile and confirm that the lesson code cannot read the parent page or the login session.

## Step 09 — Embedded activities and teacher-defined finish

Attach quizzes and coding problems with required or optional settings and independent XP. Add the bridge to open an attached activity and signal the teacher-defined finish point. Validate messages against the current frame and session and authorize the activity on the server. Preserve results and the finish signal in either order.

**Manual check** — Give the lesson 10 XP, its required quiz 5 XP, and its required coding problem 15 XP. Trigger Finish before passing the problem. Verify the lesson completes only after all requirements are met and the total becomes exactly 30 XP.

## Step 10 — Manual assignments and review

Build assignment briefs and rubrics, student submissions, instructor review, feedback, requests for changes, and resubmission. Award XP after approval. Show who needs to act next.

**Manual check** — Submit a link, request changes, resubmit, and approve. Verify XP is awarded once and the activity stays incomplete until approval.

## Step 11 — Auto-graded assignments

Build mixed quiz and coding assignments with scoring, pass marks, pending states, and feedback settings. Finalize the overall result after required grading finishes.

**Manual check** — Submit below the pass mark and then above it. Verify the first attempt earns no XP, the second completes the assignment, and duplicate judge results have no effect.

## Step 12 — Timed tests

Implement test authoring, server start and deadline, attempt limits, autosave, deadline submission even with the browser closed, asynchronous coding grading, and configurable feedback release. Enforce all timing and attempt rules on the server.

**Manual check** — Start a short test, save an answer, refresh, and confirm the same deadline and answer. Close the tab until after expiry. Reopen and verify the saved answer was submitted, a late edit is rejected, and the attempt limit applies.

## Step 13 — Level unlocking

Connect actual lesson, practice, assignment, and test results to the level checklist and server-side access rules. Show pending review, missing work, completion, and optional items. Make concurrent grading and review results safe.

**Manual check** — Leave the manual assignment pending. Confirm the next level is locked on the map and via its direct URL. Approve the assignment in a teacher session and verify the student can open the next level.

## Step 14 — Human interview requests and pass outcomes

Create one request at each milestone boundary. Build the student notice and interviewer queue, meeting details, feedback, and pass decision. Allow progression while the interview is pending. Add the fail transition in Step 15.

**Manual check** — Complete Milestone 1 and refresh several times. Verify a single request, access to the next milestone, and rejection of a decision from an unassigned interviewer. Record a pass and confirm saved later progress is available.

## Step 15 — Failed-interview repeats

Record failure and create a new milestone attempt in one consistent server operation. Hold later access and restore it after a repeat interview passes. Preserve historical work and awards. Protect against duplicate, late, and concurrent decisions.

**Manual check** — Start Milestone 2 while the Milestone 1 interview is pending. Fail that interview and confirm Milestone 1 restarts and Milestone 2 work is saved. Repeat Milestone 1, pass the new interview, and confirm Milestone 2 resumes and XP stays unchanged for previously credited items. Re-send the original fail and verify there is no second reset.

## Step 16 — Instructor MCP server

Use the same authorization and draft services as the instructor portal. Expose tools for listing editable levels, creating or updating drafts, creating or attaching both embedded activity types, configuring XP and finish behavior, and returning preview URLs. Validate inputs, track draft revisions, and audit changes. The instructor publishes through the portal. Test with the AI client the teachers will use.

**Manual check** — Ask the connected client to create a draft with a quiz, a coding problem, distinct XP values, and a finish action. Verify the draft in its portal preview. Verify that the connection cannot edit other instructors’ courses or publish a draft.

## Step 17 — Pilot readiness

Add roster import, invitation resend, review and progress views, and basic operational logs. Verify staging, migrations, backups, and the documented restore process. Check the real workflows at all target viewport widths and with keyboard navigation. Finish staff onboarding and troubleshooting runbooks.

**Manual check** — Run the two-milestone demo with all four roles. Invite a student, publish an MCP-authored lesson, complete embedded work, both assignment types, and a timed test. Verify XP and level progression. Fail the first milestone interview after the student starts the next milestone, then repeat and pass. Verify later work returns and XP remains correct.

## Start now

Run Step 01 only. Inspect the workspace, implement the project foundation and responsive design system, create the initial documentation, and run the relevant checks. Give me the exact preview URL, viewport sizes, and expected results for the manual check. Stop after Step 01.
