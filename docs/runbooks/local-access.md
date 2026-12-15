# Local access runbook

Start the [local Supabase stack and configure the environment](local-auth.md). From the checkout root:

```sh
npm run db:migrate
npm run db:seed
npm run dev
```

`npm run db:migrate` uses the pinned CLI and targets the local stack. If you chose a custom `SUPABASE_HOME`, use the same value for the migration command. The access migration backfills Auth accounts and the publishing migration adds draft outlines and version pointers. The [repeatable seed](../../scripts/seed-access.mjs) creates local `example.org` accounts and a two-milestone course draft. It preserves existing fixture passwords, saved outlines, course titles, published versions, and enrollments. For the quiz attempt workflow, use the [Step 05 sample check](../features/course-publishing.md#step-05-sample-check). An optional namespace such as `npm run db:seed -- e2e1` creates separate records for testing.

| Local account | Initial access |
| --- | --- |
| `access-admin@example.org` | Admin |
| `access-student-a@example.org` | Student, unenrolled on a fresh seed |
| `access-student-b@example.org` | Student, unenrolled on a fresh seed |
| `access-instructor-a@example.org` | Instructor, assigned to Full Stack Development |
| `access-instructor-b@example.org` | Instructor, unassigned on a fresh seed |

The initial fixture password is `TrainE-Fixture24!`. Use [Sign in](http://localhost:3000/sign-in). The development seed confirms synthetic accounts directly so the manual access check can start from sign-in. To exercise a real invitation, use the admin screen and open [Mailpit](http://127.0.0.1:54324/).

## Verify and troubleshoot

- Run `npm run test:access` with the local stack, `.env.local`, and Playwright Chromium configured. The suite uses isolated fixtures to check the dialogs, scoped permissions, version pinning, and locked-level access. See the [access](../features/access-management.md#manual-verification) and [publishing](../features/course-publishing.md#manual-verification) guides for manual checks.
- If the student catalog shows **Awaiting publication**, use an assigned instructor account to publish the saved draft. Existing enrolled students stay on their original snapshot after later releases.
- If the account or admin page cannot load, run `npm run db:migrate` and check the local API with `npm run auth:status -- --output-format json`. The native runtime can start PostgREST on demand.
- If course access is denied, verify both the selected member’s role and course grant. Check the route as that member, since an Admin can see course metadata in the admin workspace regardless of enrollment. To restore the initial manual fixture state, remove Student A’s enrollment or Instructor B’s assignment through **Course access**.
- To refresh the checked-in database types after a migration, run `npx supabase gen types typescript --schema public > lib/access/database.types.ts`, then format the file with Biome and run `npm run typecheck`.

## Hosted setup and recovery

Apply the migration through the hosted project’s reviewed migration process after configuring its [Auth settings](local-auth.md#hosted-configuration). A database operator can bootstrap the first Admin by inserting the trusted account’s member UUID and `admin` role in `public.member_roles` after account provisioning. Subsequent grants use the Admin workspace. The local fixture command is restricted to a loopback stack.

Take a database backup before applying schema changes to a hosted environment. If course access is misconfigured, correct the role or grant before considering a database restore. A deployment rollback can leave this additive migration applied so existing access records remain available. The pilot backup and restore exercise is planned for Step 17.
