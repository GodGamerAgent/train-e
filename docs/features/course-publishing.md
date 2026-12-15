# Course lesson builder and publishing

| Entry point | Behavior |
| --- | --- |
| `/courses` | Students and instructors share the same course library showing enrolled courses and teaching assignments with a published version or **Awaiting publication**. |
| `/courses/[slug]` | Both roles use the same Khan Academy-inspired course shell with a persistent left sidebar (**milestones → levels → lessons and activities**, collapsible on phones) and a main reading/editing canvas. Students see their pinned published version with open-level lessons and interactive assessments. Assigned instructors toggle **Edit course** / **View course** on the same page without losing unsaved draft edits. |
| `/courses/[slug]?edit=1` | Opens `/courses/[slug]` directly in teacher edit mode for assigned instructors. Unassigned users and students receive 404. |
| `/courses/[slug]/levels/[level]` | Renders the open level’s published lessons and interactive assessments. Direct requests for locked levels return 404. |

## Editable course sidebar

- On desktop widths (`>= 56rem`), the course page uses a full-bleed layout with the sidebar docked flush to the left edge of the viewport beside the main canvas. On narrow screens (`< 56rem`), the outline collapses behind a **Course outline** toggle button so lessons have full width to read.
- Milestones use single-active accordion behavior by default: only the active milestone is expanded while other milestones stay collapsed. Locked levels and activities are greyed out (`data-locked="true"`) in both the sidebar and overview cards.
- In edit mode, assigned instructors have keyboard-accessible and drag-and-drop hierarchy controls directly in the sidebar (with transparent nested controls): **Add milestone**, **Add level** inside each milestone, and **Add lesson**, **Add quiz**, **Add problem set**, **Add assignment**, and **Add test** inside each level, plus **Rename**, move up (`↑`), move down (`↓`), and **Remove** controls. Adding an item immediately selects it, expands its milestone, and opens its inline editor in the canvas.

## Single WYSIWYG editing canvas for lessons

Assigned teachers build lessons in three ways that all update the same live canvas:

1. **WYSIWYG rich-text block editor & direct manipulation** ([`components/lesson-canvas.tsx`](../../components/lesson-canvas.tsx)): edit course, milestone, level, and lesson titles inline; edit **Heading**, **Text** (with contextual bold/italic/code/link formatting toolbar and `Cmd/Ctrl+B/I/E` shortcuts), **List** (Enter/Backspace item management), **Image** (with alt text, caption, and safe URL checks), **Callout** (inline tone switcher), **Table** (inline cell editing), **Divider**, and **Code example** blocks directly on the page; reorder blocks via drag-and-drop (`⋮⋮`) or keyboard `↑`/`↓`, duplicate/remove from the transparent block rail, and insert blocks directly between existing blocks with the inline `+` inserter.
2. **Raw editing** shows a full-width Markdown and HTML editor with **Copy source**. Choose **Render** to see the full-width result or **Visual** to return to the block editor. The editor keeps hand-written Markdown and HTML source when switching modes. HTML uses an allowlist of supported tags and attributes. [Source parsing](../../lib/courses/content.ts) · [HTML allowlist](../../lib/courses/html-sanitize.ts)
3. **MCP Connector** ([`components/mcp-connector-panel.tsx`](../../components/mcp-connector-panel.tsx), [`lib/mcp/connector.ts`](../../lib/mcp/connector.ts), [`lib/courses/mcp-actions.ts`](../../lib/courses/mcp-actions.ts)): displays live connection status, calls an approved MCP server (or clearly labeled local development fixture), validates proposed content through the same assignment checks and content validators as manual edits, and renders a review preview inside the canvas with **Apply to draft** and **Discard** controls.

Add an **Interactive lesson** block to paste or upload HTML, CSS, and JavaScript and run it in the sandboxed renderer. [Interactive lesson setup and preview](interactive-lessons.md)

## Interactive quiz and problem authoring

- Quizzes, problem sets, assignments, and tests share an in-page editor for **Multiple choice**, **Multiple select**, **Short answer**, **Fill in the blanks**, **Match the following**, and **Written response**. Teachers can reorder questions and set points, hints, explanations, and private rubrics. [Assessment editor](../../components/assessment-canvas.tsx)
- **Preview as student** switches the canvas to the interactive [`AssessmentRunner`](../../components/assessment-runner.tsx) on the same page so teachers can test grading before publishing.
- Answer keys (`correctOptionIds`, `acceptedAnswers`, `rubric`) and pre-submission `explanation` text are stripped in PostgreSQL (`train_e_private.student_safe_assessment` in [`supabase/migrations/20261207000300_lesson_builder.sql`](../../supabase/migrations/20261207000300_lesson_builder.sql)) and again in [`lib/courses/server.ts`](../../lib/courses/server.ts). Student answer checks run server-side through `public.student_grade_activity`.

## Quiz attempt history

For enrolled students, **Submit** grades the pinned publication and saves the submission in the same database transaction. Multiple select earns full credit only when the selected options exactly match the correct set. A retry of the same request returns the original attempt. Checking again after a successful submission creates a separate attempt. Expand **Attempt history** to see scores and released feedback after reloading. Use **Load older attempts** when more results are available.

Students answer the whole activity before submitting. Hints use a yellow control and record the teacher-configured XP deduction on the server when revealed. Correct answers show a green tick, and incorrect answers show a red cross. The first result opens by default when students return to a submitted quiz. **Revise** starts with the first answers and feedback. **Re-test** starts with empty answers. **Attempt history** lists previous scores and feedback. The first submission earns any eligible XP, and later submissions are practice.

For fill-in-the-blank questions, use `___` to place each blank in the prompt and enter one accepted answer per line for each blank. For matching questions, enter each item beside its correct match. Learners pick from a separate list of choices. Each question earns its configured points when every blank or pair is correct and gives feedback for each part after submitting.

History is private to the enrolled student and scoped to the same published version, level, and activity. Teacher previews use temporary results. Written responses are saved with the attempt and scored separately from auto-graded questions. Instructor review and feedback for written submissions are planned for Step 10. [Attempt migration](../../supabase/migrations/20261208000100_quiz_attempts.sql) · [History component](../../components/assessment-history.tsx)

## Drafts, publishing, and concurrency protection

- **Save draft** stores edits privately in `course_drafts` with optimistic revision checks (`p_revision` → PostgreSQL `40001` conflict if a newer draft was saved elsewhere, keeping the current browser’s edits intact).
- **Publish** validates and saves the draft and creates an immutable snapshot in `course_versions` in one transaction. Existing student enrollments remain pinned to their snapshot while new enrollments pin the latest published version.

## Verification

Automated coverage:

- [`tests/content-utils.spec.ts`](../../tests/content-utils.spec.ts) — HTML allowlist sanitizer, safe URL checks, Markdown parser, Raw-to-Visual source preservation, answer-key stripping, and local grading (`npm test`).
- [`tests/portal-access.spec.ts`](../../tests/portal-access.spec.ts) — roles, RLS, enrollment pinning, locked-level 404s, revision conflicts, and viewport overflow checks (`npm run test:access`).
- [`tests/lesson-builder.spec.ts`](../../tests/lesson-builder.spec.ts) — full teacher-to-student workflow at desktop and phone widths (`320`–`1440 px`), light/dark theme toggle, visual + mixed Raw HTML/Markdown lesson authoring, MCP proposal review, quiz authoring + student preview, server-side student grading, and answer-key privacy (`npm run test:access`).

### Manual verification

1. Run `npm run auth:start`, `npm run db:migrate`, and `npm run db:seed`. Sign in as `access-instructor-a@example.org` (password `TrainE-Fixture24!`) and open `/courses/full-stack-development`.
2. Click **Edit course**. From the left sidebar, click **Add milestone** and **Add level**, then open **Build a first page** and click **Add lesson**.
3. Insert a callout, table, divider, or code example, then choose **Raw** and add Markdown and allowlisted HTML. Choose **Render** to see the result and return to **Visual** to confirm the source is preserved.
4. Open **MCP Connector**, verify the status badge, enter a prompt, review the proposed blocks in the canvas, and click **Apply to draft**.
5. Click **Add quiz** under **Build a first page**, add Multiple choice, Multiple select, Short answer, and Written response questions with hints and explanations, and test them with **Preview as student**.
6. Click **Save draft**, reload the page, confirm all edits persist, and click **Publish**.
7. Enroll `access-student-a@example.org` from `/admin/access`, sign in as Student A, open `/courses/full-stack-development` at desktop and phone widths (`375 px`), verify the collapsible mobile outline, read the published lesson, complete and check the quiz, toggle light/dark mode, and confirm editing tools, `/courses/full-stack-development?edit=1`, drafts, and answer keys remain inaccessible.

### Step 05 sample check

1. With the local stack running and migrations applied, run `npm run db:seed -- step05`. Sign in as `access-instructor-a-step05@example.org` with the local fixture password `TrainE-Fixture24!`. Open [the Step 05 draft](http://localhost:3000/courses/full-stack-development-step05?edit=1) and choose **Publish**.
2. Sign in as `access-admin-step05@example.org`. In [Course access](http://localhost:3000/admin/access), choose **Add access**, pick the **Full Stack Development** course with slug `full-stack-development-step05`, and enroll `access-student-a-step05@example.org`.
3. Sign in as the enrolled student and open [the Step 05 course](http://localhost:3000/courses/full-stack-development-step05). Under **Build a first page**, select **Style a simple page**. Choose `<main>`, **aria-label**, and **aria-labelledby**, then select **Submit**. Expect **5 / 5**.
4. Choose **Re-test**, enter the original answers again, and also select **data-color** before submitting. Expect **2 / 5** and the explanation for the multiple-select question. Reload, return to **Style a simple page**, and open **Attempt history**. Expect **2 / 5** above **5 / 5** with the released feedback under each result.
