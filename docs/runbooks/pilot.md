# Pilot rehearsal and operations

## Start the local pilot

1. Start Supabase, apply migrations with `npm run db:migrate`, and run `npm run db:seed:pilot`. The seed requires the local `example.org` fixture domain. It creates the two-milestone draft, enrolls the pilot student, and assigns the pilot interviewer. Rerunning it preserves an edited or published pilot draft.
2. Run `npm run dev`, `npm run lesson:frame`, and `npm run judge:start` in separate terminals. The worker grades coding submissions and submits saved timed work when its deadline passes.
3. Sign in at `http://localhost:3000/sign-in`. The development accounts are `access-admin-pilot@example.org`, `access-instructor-a-pilot@example.org`, `access-student-a-pilot@example.org`, and `access-interviewer-pilot@example.org`. The fixture password is `TrainE-Fixture24!`.

## Rehearse the four roles

1. As admin, open **Administration → Pilot operations**. Import a one-column CSV headed `email` with up to 50 college addresses. Existing accounts are enrolled without a duplicate invite. Failed rows can be retried independently. Use **Resend pending invitation** for an unconfirmed account and inspect local delivery in Mailpit. Assign an interviewer to the course under **Interview access**.
2. As instructor, open **Account → Instructor MCP** and connect a client using the steps in the [instructor MCP guide](../features/instructor-mcp.md). Create or revise a lesson and attach both exercise types. Review the result in the preview, then publish [the pilot course](http://localhost:3000/courses/full-stack-development-pilot?edit=1).
3. As the enrolled pilot student, open the course. Finish **Landmarks and practice**, answer `main` in the attached quiz, and submit `print(stdin.trim())` in the coding activity. Submit evidence for **Review your project**. As instructor, request a change, then approve the student's resubmission from **Assignment reviews**. Complete the mixed assignment with `CSS` and `print(stdin.trim())`, and the timed test with `HTML`. Test autosave by closing and reopening the test before expiry, then leave a saved answer and wait for expiry.
4. Start **Trace a request** in the second milestone. As interviewer, open **Account → Assigned interviews**, schedule the first interview, and record that a repeat is required. Verify that earlier work outside the affected milestone and its XP stay recorded. Complete the first milestone again and record a pass. Later work becomes accessible again. Complete the final interview to show **Course complete**.

The automated pilot suite covers the database workflows and portal role boundaries. The roster/progress smoke test checks widths of 320, 375, 768, 1024, and 1440 pixels.

## Staging

Use a separate Supabase project and separate credentials for staging. Configure the Site URL, allowed password setup/recovery redirects, approved college domain, and mail delivery. Deploy the web app and worker with matching migrations. Deploy the lesson renderer on a separate cookieless HTTPS origin, set `NEXT_PUBLIC_LESSON_FRAME_URL` before building, and give its server the exact allowed `TRAIN_E_SITE_URL`. Run one new test through its deadline with the tab closed, check workbench and job errors, and connect the institution's chosen MCP client before scheduling the pilot.

## Backups and restore

Before applying staging migrations, take a backup using the [Supabase project backup and restore workflow](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). Preserve the app tables in `public` and `train_e_private`, their policies, the Auth user IDs they reference, and migration history. Store backups in restricted storage. Restore to a separate instance, compare record counts and published versions, and verify sign-in and scoped access before promoting a restored database.

For the local development rehearsal, a PostgreSQL 17 custom-format export of `auth`, `public`, `train_e_private`, and `supabase_migrations` was restored into a disposable database in the same cluster. The restore list excluded provider-managed default ACL entries, which the local database role cannot recreate. Object-level grants were retained and checked. The restored data included the sample course and migration records. This exercise verifies the local database restore. A hosted staging restore needs the actual project's roles, backup, and service configuration.

## Troubleshooting

- If invitation delivery fails, verify SMTP or Mailpit and check the provider cooldown. Use the existing account when an invite was accepted.
- If an assessment stays pending after the deadline, check that the worker process uses the same database and the latest code. The database continues to reject expired edits while the worker is down.
- If an interview is missing, check the student's required activity statuses, pinned version, and course interviewer assignment.
- If a draft tool reports a conflict, read the latest revision before editing. Check role assignment, the token expiry, and the request URL when authorization fails.
