# Train-e implementation plan

## Goal and scope

Train-e is an invitation-only internship training platform for the college. Full Stack Development is the first course. Instructors design the curriculum and write the lessons, practice problems, assignments, and tests. The development team builds the system and a small two-milestone demo to verify it.

The first release includes teacher-defined XP, automated grading, manual assignment review, human milestone interviews, and instructor authoring through MCP. AI mock interviews, integration with the college’s Mac lockdown system, streaks, and public rankings follow the core release.

## Roles and workflows

| Role | Responsibilities |
| --- | --- |
| Admin | Invite users, assign roles, enroll students, grant instructor access, and manage the roster. |
| Instructor | Build course structure and activities, preview and publish assigned courses, review manual assignments, and author lesson drafts through MCP. |
| Student | Activate an account, reset a password, open enrolled courses, complete activities, track XP, and see interview information. |
| Interviewer | Manage assigned interviews, add meeting details, and record pass or fail with feedback. |

People may have multiple roles. Server-side checks require the appropriate role and access to the specific course, enrollment, or interview. Admins provision accounts and send a one-time password setup link to the student’s college email. Students then sign in with email and password and can reset their password. Public registration is disabled.

## Course and progression model

The structure is **Course → Milestone → Level → Activity**. Level 1 opens on enrollment. Each subsequent level opens after the preceding level’s required activities are complete, subject to milestone interview rules. Display the reason for each locked level and apply the same restrictions to direct URLs and submission endpoints. Optional activities can award XP without blocking progress.

Instructors edit drafts, preview them, and publish immutable versions. Enrollments use a specific published version. New edits do not change an active student’s requirements. Draft content, hidden tests, and answers must stay out of student responses.

| Activity | Authoring and completion |
| --- | --- |
| Lesson | Instructor supplies HTML, CSS, and JavaScript and attaches quizzes or coding problems. The instructor sets a finish action and marks embedded items required or optional. The finish action and all required passes are both needed to complete the lesson. |
| Standalone practice | Use a quiz or coding problem. Students see practice feedback. Coding problems support visible samples and hidden grading cases. |
| Manual assignment | Instructor supplies a brief and rubric. A student submits text or a repository link. Teacher approval completes the assignment. A request for changes allows another submission. |
| Auto-graded assignment | Instructor combines quiz and coding items and sets points and a pass mark. The platform grades it and records completion when it passes. |
| Test | Instructor combines the same item types in a timed attempt with saved work, enforced attempt limits, and configurable result release. The server finalizes saved work at the deadline and grades the attempt. |

Grades, completion, and XP are separate. Instructors set XP for lesson completion, each embedded item, standalone practice, assignments, and tests. For example, a lesson worth 10 XP with a quiz worth 5 XP and a coding problem worth 15 XP can award 30 XP. Grant each reward once per student and published reward item. The first full assessment submission is the only one eligible for XP. The instructor can set an XP deduction for revealing a hint on each question or coding problem. A student repeating a milestone must pass the work again, with previous XP preserved and no duplicate award.

### Human milestone interviews

1. After completing the final level of a milestone, the student sees an interview request. An assigned interviewer can add meeting details. The student may proceed while the interview is pending.
2. A pass clears the milestone’s interview requirement. The course completes once all required levels and interviews have passed.
3. A fail starts a fresh attempt at the first level of the failed milestone. Keep earlier milestones, old attempts, feedback, XP, and later work. Temporarily hold later milestones until the repeat interview passes, then restore access to saved progress.
4. Grade and review against the originating attempt. A stale grade or an old interview decision cannot satisfy a fresh attempt or trigger another reset.

## Architecture and UI

| Area | Initial choice |
| --- | --- |
| Web and data | Next.js with TypeScript, PostgreSQL, and Supabase Auth if starting from an empty repository. One web app with shared server-side business rules and repeatable migrations and seeds. |
| Lesson rendering | A sandboxed browser frame served from a separate, cookieless origin. Instructor code can open attached activities or signal the finish point through a narrow bridge. The server controls grades, awards, and access. |
| Grading | One quiz grader and one isolated coding judge behind an adapter. Start with JavaScript and standard input/output. Keep hidden tests server-side and enforce network, time, memory, and output limits. |
| MCP | Instructor-scoped draft authoring through the same permissions and validation as the portal. Support lesson files, embedded activities, XP, finish settings, and preview. Publish from the portal. |
| Interface | Black `#000000` canvas, blue `#0673F9` accent, white `#FFFFFF` primary text, and readable near-black surfaces. Use shared components and verify 320, 375, 768, 1024, and 1440 px widths. Provide keyboard focus, labeled controls, and scoped scrolling for code and tables. |

## Incremental delivery and acceptance checks

Run one step at a time using [Prompt.md](Prompt.md). Each step includes implementation, relevant automated checks, a manual test, and the documentation update. The next step starts after the current step is reviewed.

| Step | Deliverable | Acceptance check |
| --- | --- | --- |
| 01 | Project and responsive design system | The component preview is usable at narrow, tablet, and desktop widths. |
| 02 | Invite-only authentication and recovery | A student accepts an invitation, signs in, resets the password, and can sign in with the new password. |
| 03 | Roles, admin tools, and enrollments | An unassigned student or staff member cannot access protected records through the UI or API. |
| 04 | Course editor, publishing, and catalog | An enrolled student sees the published level map. Draft edits leave the active version intact. |
| 05 | Quiz editor and grader | Single-choice and multiple-select questions score correctly and answers stay private until release. |
| 06 | Coding problems and judge | Sample and hidden cases produce the expected verdicts. Submission state survives refresh. |
| 07 | XP ledger | Passing the same reward item twice credits it once. |
| 08 | Sandboxed lesson preview and publishing | Teacher HTML/CSS/JS works on small and large screens inside the lesson frame. |
| 09 | Embedded exercises and finish action | A student cannot finish the lesson until the finish signal and required embedded passes are recorded. |
| 10 | Manual assignments | A request for revisions keeps the assignment incomplete. Approval after resubmission completes it and awards XP once. |
| 11 | Auto-graded assignments | A mixed quiz and coding submission is graded after its results arrive. A passing attempt grants completion and XP. |
| 12 | Timed tests | Work survives refresh, the deadline is enforced, and a timed-out attempt is submitted even if the tab closes. |
| 13 | Level unlocking | With one required activity incomplete, the next level remains locked. Completing that activity opens it. |
| 14 | Human interviews | One request appears at the milestone boundary. The student can advance while the decision is pending. |
| 15 | Interview failure and repeat | The affected milestone restarts, later work is preserved and restored after a pass, and repeat activity does not duplicate XP. |
| 16 | Instructor MCP | An authorized instructor creates a lesson draft with both embedded activity types and opens it in the portal. |
| 17 | Pilot readiness | A roster and the two-milestone demo run end to end. Backup/restore and instructor handoff are documented and verified. |

## Documentation and handoff

Every development step includes maintainable documentation in the same change as the code. Update `README.md` for setup and entry points, `docs/README.md` for navigation, `docs/technology.md` for the technology inventory, and the relevant feature and operations pages for what changed. Keep the source of truth in one place and link to it from other pages.

- **Technologies.** Record every technology adopted by the project, including frameworks, runtimes, direct libraries, services, developer tools, and test tools. Record its purpose, supported version or the file that pins it, where it is used, local setup, official documentation, and any project-specific maintenance or replacement procedure. Group related libraries where useful. Use the lockfile for transitive packages.
- **Implementations.** Describe each implemented feature or workflow with its purpose, entry points, relevant files, data and state changes, permissions, failure behavior, and how to verify it. Cover user workflows as well as jobs, integrations, and operational behavior. Update the documentation when behavior changes.
- **Operations.** Record how to run migrations and seed data, configure email and the judge, deploy and roll back, back up and restore, and diagnose common failures. Describe environment variables by name and purpose with safe example values.
- **Verification.** Link to automated tests and give a manual procedure with the route, role, inputs, and expected result. Distinguish simulations and planned work from verified implementation.

The release check uses a two-milestone demo. An instructor creates a lesson with an embedded quiz and coding problem through MCP. A student finishes it, earns the configured XP, completes both assignment types and a timed test, and advances while awaiting an interview. Record a fail, confirm that the milestone restarts, then record a pass on the repeat and confirm later progress returns. The instructor should be able to repeat this workflow from the documentation.
