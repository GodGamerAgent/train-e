# XP ledger

Step 07 adds a server-side XP ledger for published activities that can already earn XP (published quizzes/assessments and coding problems) and displays each student's actual XP total and award history on [Account](http://localhost:3000/account).

## Rules and data model

The [XP ledger migration](../../supabase/migrations/20261208000600_xp_ledger.sql) creates `public.xp_awards` with a database uniqueness constraint `xp_awards_student_reward_unique` on `(student_id, course_version_id, activity_id, reward_key)`.

- **One award per student and published reward item**: `train_e_private.record_xp_award` inserts with `on conflict on constraint xp_awards_student_reward_unique do nothing`, preventing duplicate awards across retries, concurrent grading calls, duplicate judge completions, and future milestone repeats.
- **First full submission only**: Retests, practice submissions, failed first submissions, and coding sample runs (`mode = 'samples'`) earn `0 XP` and never create ledger rows.
- **Hint deductions**: Teacher-configured hint costs (`hintXpCost`) are deducted on the affected question or coding problem when the hint was revealed before the first submission. `public.student_assessment_hint` also guards against recording coding hints after the first coding submission.
- **Server-side finalization**:
  - Assessments record XP inside `public.student_grade_activity` when the first complete submission earns `> 0` XP.
  - Coding problems record XP inside `public.finish_coding_job` and `public.finish_workbench_job` when an active lease transitions a `mode = 'submit'`, `first_submission = true` job from `pending` to `accepted` with `xp - hint_cost > 0`.
- **Permissions and RLS**: Row-level security grants `select` on `public.xp_awards` to `authenticated` only where `student_id = auth.uid()` and the member holds the `student` role. Authenticated clients receive no `insert`, `update`, or `delete` privileges; only `security definer` server functions write awards.

## Existing eligible results (backfill decision)

The Step 07 migration performs an **idempotent backfill** of eligible first submissions already saved before the ledger table existed:

- **Assessments**: Earliest `public.quiz_attempts` row per `(student_id, course_version_id, activity_id)` where `grade->>'xpEligible'` is `true` and `(grade->>'xpEarned')::integer > 0`, using `submitted_at` as `awarded_at`.
- **Coding problems**: `train_e_private.coding_jobs` rows where `mode = 'submit'`, `first_submission = true`, `verdict = 'accepted'`, and `xp - hint_cost > 0`, using `requested_at` as `awarded_at`.

Both backfill statements use `on conflict on constraint xp_awards_student_reward_unique do nothing`. Practice attempts, sample runs, and unaccepted submissions are excluded. This ensures students who already passed eligible activities before Step 07 see accurate totals immediately without re-submitting (which would be practice-only and earn `0 XP`).

## Student Account view

Account reads the ledger through the signed-in student’s authenticated Supabase client. PostgreSQL computes **Total XP** over all awards visible under RLS and returns up to 25 history entries at a time. Use **Older awards** to continue chronologically and **Newest awards** to return to the first page. The ledger accepts the full range of published quiz scores, including awards above 10,000 XP. [Account loader](../../lib/xp/server.ts) · [XP history migration](../../supabase/migrations/20261209000100_xp_history.sql)

## Verification

- **Automated integration tests**: [`tests/xp-ledger.spec.ts`](../../tests/xp-ledger.spec.ts) verifies sample runs (`0 XP`), passing a 15 XP coding problem (`Sum two numbers`) twice (`15 XP` once), replaying `finish_workbench_job` (no duplicate), passing a second coding problem (`Double the input`, `10 XP` minus `2 XP` hint = `8 XP`), passing a quiz with hint deduction and concurrent `student_grade_activity` calls, and RLS isolation (Student B sees `[]`; direct inserts fail with `42501`).
- **Browser tests**: [`tests/lesson-builder.spec.ts`](../../tests/lesson-builder.spec.ts) covers the full UI flow including Account total and history rendering.

### Manual check

1. Run `npm run db:migrate` and `npm run db:seed -- step07`. Start the app (`npm run dev`) and the coding judge worker (`npm run judge:start`).
2. Sign in as `access-instructor-a-step07@example.org` (`TrainE-Fixture24!`), open `/courses/full-stack-development-step07`, click **Edit course**, then **Publish**.
3. Sign in as `access-admin-step07@example.org`, open `/admin/access`, and enroll `access-student-a-step07@example.org` and `access-student-b-step07@example.org` in `full-stack-development-step07`.
4. Sign in as `access-student-a-step07@example.org`, open `/courses/full-stack-development-step07`, select **Sum two numbers** (15 XP), enter `const [a, b] = stdin.trim().split(/\s+/).map(Number); print(a + b);`, and click **Submit** twice (waiting for **Accepted** each time). Confirm the first submission shows `15 XP eligible` and the second shows `Practice attempt · 0 XP`.
5. Open **Double the input** (10 XP, 2 XP hint cost), click **Show hint**, enter `print(Number(stdin.trim()) * 2);`, and click **Submit**. Confirm `8 XP eligible`.
6. Open `/account` and verify **XP ledger** shows **Total XP: 23 XP** with two entries: **Sum two numbers** (`+15 XP`, once) and **Double the input** (`+8 XP`, `−2 XP hint`).
7. Sign in as `access-student-b-step07@example.org` and open `/account`. Confirm **Total XP: 0 XP** and an empty award history.
