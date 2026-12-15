# Roles and course access

| Route | Access and behavior |
| --- | --- |
| `/account` | A signed-in member sees their roles and workspace links. An invited member can sign in before an administrator grants a role. |
| `/admin/users` | An Admin opens **Invite member** or **Manage roles** from the roster table. Each action opens a focused dialog. |
| `/admin/access` | An Admin adds an enrollment or assignment through **Add access** or opens an existing record’s **Remove** dialog. |
| `/courses` and `/courses/[slug]` | Students open their enrollments and instructors open their teaching assignments from the same course library. |
| `/courses/[slug]?edit=1` | An instructor with a current course assignment can edit, preview, save, and publish its private draft. See the [course guide](course-publishing.md). |

An account can hold Student, Instructor, Interviewer, and Admin roles simultaneously. Course grants require the matching role at creation and at use. Removing a role takes effect on the next request, and earlier course grants remain on record. Removing a course grant revokes that course access while leaving the member’s roles intact. Granting an existing role or course assignment again leaves one record. Admins can grant the Admin role to another account. Removing an Admin role is performed by another administrator.

Inviting and granting roles are independent operations. The invitation creates a member through an Auth trigger, and the email travels through the existing invitation flow. If an email already belongs to an activated account, manage its roles on the same page. Mailpit captures development invitations.

Missing permissions yield a 404 on protected pages and an error on writes. Both page reads and server actions verify the current session and applicable grants. The [migration](../../supabase/migrations/20261207000100_access_management.sql) enforces row and column permissions at the Data API. The [access service](../../lib/access/server.ts), [server actions](../../lib/access/actions.ts), and [automated access checks](../../tests/portal-access.spec.ts) cover the application behavior.

## Manual verification

1. Follow the [local access runbook](../runbooks/local-access.md). As `access-admin@example.org`, open [Course access](http://localhost:3000/admin/access) and click **Add access**. Enter `access-student-a@example.org`, choose **Full Stack Development** and **Student enrollment**, then click **Add access** in the dialog. Expect the dialog to close and the new record to appear in the table.
2. As **Student A**, open [My courses](http://localhost:3000/courses) and click **Full Stack Development**. Expect the pinned level map if published, or **Enrolled** before publication. As **Student B**, open [the same course URL](http://localhost:3000/courses/full-stack-development) directly. Expect 404. Also try [Users and roles](http://localhost:3000/admin/users) while signed in as a student and expect 404.
3. As **Instructor A**, open the [course editor](http://localhost:3000/courses/full-stack-development?edit=1), edit **Working title**, and click **Save draft**. Refresh and expect the saved title. As **Instructor B**, open the same draft URL and expect 404. As Admin, add an **Instructor assignment** for Instructor B and retry. Remove this assignment through the row’s **Remove** dialog to repeat the baseline check.
4. As Admin, open [Users and roles](http://localhost:3000/admin/users). Invite a fresh address such as `access-review@example.org` and check the captured invitation in [Mailpit](http://127.0.0.1:54324/). In **Manage roles**, grant that email **Student** and **Interviewer** separately. Expect both roles on the member’s account after setup.
5. Check admin pages at **320, 375, 768, 1024, and 1440 px** wide and at **667 × 375** in landscape. Expect records to scroll inside their table at narrow widths. Open a dialog with Enter, Tab through its controls, then press Escape and check that focus returns to its opener.

The Full Stack Development fixture starts with a private outline. See the [publishing guide](course-publishing.md) to make a version available to enrolled students. The Interviewer role gets its own workflow in Step 14.
