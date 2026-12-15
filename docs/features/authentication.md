# Invite-only authentication

| Entry point | Who can use it and what happens |
| --- | --- |
| `npm run auth:invite -- <email>` | A local operator with the Supabase secret key invites an address at the configured college domain. Mailpit captures the message. |
| `/auth/set-password` | The invited person follows the email link and submits a new password. The link expires in one hour and Supabase accepts it once. |
| `/sign-in` | A user enters the invited email and current password. Students and instructors land on `/courses`. Admins and other roles land on `/account`. Incorrect credentials get the same message. |
| `/account` | A user with a server-verified session can see their email, roles, and links to their workspaces. Visitors are redirected to sign in. |
| `/forgot-password` | Anyone can request a reset. Validly formatted known and unknown addresses receive the same on-screen response. Mailpit captures mail for an existing account. |
| `/auth/reset-password` | The link holder can choose a new password. The link expires in one hour and Supabase accepts it once. The previous password stops working. |

The sign-in and recovery forms give field-specific messages for empty inputs. Valid email syntax is checked while typing. Every password field shows a live checklist directly below the input and has a transparent animated eye toggle with an accessible Show or Hide label and reduced-motion support. The confirmation field also checks that the two entries match. The sign-in checklist is informational so older credentials can still be used. New passwords must use 12 or more characters, no more than 72 UTF-8 bytes, both uppercase and lowercase letters, and a number or symbol. They must match in both fields and exclude whitespace, control characters, and `|`. Train-e applies the same rules on the server. Supabase continues to enforce its provider-side minimum.

If confirmation differs or the provider rejects the new password, the form preserves the draft for correction. Invalid, expired, and used links share one message. The invitation page directs the user to the college administrator, and the recovery page offers a new reset link. The email link pages require JavaScript to read their URL fragments.

Signup is disabled in [Supabase configuration](../../supabase/config.jsonc). See the [architecture](../architecture.md#step-02-identity-boundary), [server actions](../../lib/auth/actions.ts), and [automated auth checks](../../tests/authentication.spec.ts). The [course access guide](access-management.md) covers invitations through the admin interface.

## Manual verification

1. Follow the [local auth runbook](../runbooks/local-auth.md). As a development operator, run `npm run auth:invite -- student@example.org`. Use a fresh address such as `student2@example.org` on repeat runs.
2. As the invited user, open [Mailpit](http://127.0.0.1:54324/), open **Set up your Train-e account**, and choose **Set up my password**. At `/auth/set-password`, enter and confirm a new password, then choose **Save password**. Expect the sign-in page and **Your password is set.**
3. At [Sign in](http://localhost:3000/sign-in), enter the invited email and password. Expect [Your account](http://localhost:3000/account) to show the email. Choose **Sign out** and expect **You signed out.** Reopen `/account` directly and expect a redirect to sign in.
4. Choose **Forgot password?**, enter the same email, and choose **Send reset link**. Expect **If an account exists for that email, a password reset link will arrive shortly.** In Mailpit, open **Reset your Train-e password** and choose **Reset my password**. Type and confirm a different password, then save. Expect the reset success message on the sign-in page. Confirm the old credentials fail and the new credentials open `/account`.
5. Reopen either email and submit the form again. Expect **This link is invalid, expired, or already used.** Visit `/signup` and expect 404. The [automated checks](../../tests/authentication.spec.ts) also call the local provider directly and expect `signup_disabled`.
6. Check the sign-in, recovery, and password forms at **320, 375, 768, 1024, and 1440 px** wide. Check landscape at **667 × 375**. Expect labeled controls with visible keyboard focus, reachable actions, and no page-wide horizontal scrolling. Press Tab and activate **Skip to content** from a password email link. You should be able to Tab into the password form with the link intact.
7. Submit an empty sign-in form and expect **Enter your email address.** and **Enter your password.** Type `student@`, then `student@example.org`, and check that the email feedback updates as you type. On a fresh password link, submit the empty form to see the two password-specific messages. Type a new password containing a space or `|`, correct it, and then match the confirmation. Check that the checklist updates and **Show** and **Hide** preserve the value.
