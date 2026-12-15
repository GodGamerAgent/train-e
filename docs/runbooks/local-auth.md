# Local authentication runbook

## Start the services

From the checkout root, run `npm ci` and `npm run auth:start`. The CLI chooses a runtime for a new local stack. On Apple silicon macOS 14+ and supported Linux, `npm run auth:start -- --runtime native` selects the native runtime explicitly. On a machine with a running Docker-compatible engine, `npm run auth:start -- --runtime docker` selects containers explicitly. The first startup downloads the pinned service builds. See [runtime requirements](https://supabase.com/docs/guides/local-development/docker-and-native-runtimes).

Copy [`.env.example`](../../.env.example) to `.env.local`. Run `npm run auth:status -- --output-format json` and copy the local keys from the output’s `env` object into that file. Keep `.env.local` private. Restart Next.js after changes and open [Sign in](http://localhost:3000/sign-in).

| Setting | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase API origin. Use `http://127.0.0.1:54321` for the local stack. |
| `SUPABASE_PUBLISHABLE_KEY` | Local `PUBLISHABLE_KEY`. The app uses it for user-facing Auth API calls. |
| `SUPABASE_SECRET_KEY` | Local `SECRET_KEY`. Used by the server-side admin invitation action, the development invite command, and the fixture seed. |
| `TRAIN_E_SITE_URL` | Train-e origin, `http://localhost:3000` locally. Match `auth.site_url` in [`supabase/config.jsonc`](../../supabase/config.jsonc). The app sets `Secure` cookies for HTTPS sites. |
| `TRAIN_E_COLLEGE_EMAIL_DOMAIN` | Address domain accepted by the local invitation command. Use `example.org` for development fixtures and tests. |
| `SUPABASE_HOME` | Optional CLI data and cache directory override. Use the same value for start, status, stop, and the auth suite. |

## Accounts, email, and tests

- Run `npm run auth:invite -- student@example.org`. Mailpit captures the message at [http://127.0.0.1:54324/](http://127.0.0.1:54324/). Use a new fixture address for each invitation check. Development messages stay in the local mail capture service.
- The CLI initializes the managed Auth schema automatically. The [service lockfile](../../supabase/supabase.lock) pins the PostgreSQL, Auth, and Mailpit builds. Follow the [access runbook](local-access.md) to apply application migrations and seed the local role fixtures.
- Run `npm run test:auth` after installing Playwright Chromium. It uses the real local stack, creates unique `@example.org` fixtures, reads captured messages through Mailpit, and backdates one disposable invitation to check expiry. Run against a local development stack with the `example.org` domain and site URL `http://localhost:3000`. It reuses the Next.js server on port `3000` if it is already serving the app.
- After changing `supabase/config.jsonc` or an email template, use `npm run auth:stop` and `npm run auth:start` to reload the local provider. Stopping preserves the local database and accounts. The [auth feature guide](../features/authentication.md#manual-verification) documents the full click sequence.

## Troubleshooting

- If a message is missing, check the recipient in Mailpit and confirm the local Auth service is running. With native startup, Auth and Mailpit can take longer to respond on their first request while the CLI prepares them.
- If a link opens the wrong port or host, correct `TRAIN_E_SITE_URL` and `auth.site_url`, restart the services, and request a new message. Use `localhost` consistently for the Next.js site so its cookies follow navigation from email links.
- If the sign-in form reports the service is unavailable, check `npm run auth:status`, verify the project URL and publishable key in `.env.local`, and restart Next.js.
- If an invitation was already accepted or has expired, use a new fixture address for another local setup check. An activated account can use password recovery instead.

## Hosted configuration

Before deploying identity, configure the hosted Supabase project's [sign-in providers](https://supabase.com/docs/guides/auth/general-configuration) with email/password and email confirmations enabled, public signups and anonymous sign-in disabled, and one-hour email OTP expiry. Set the minimum password length to 12. Match the [site URL](https://supabase.com/docs/guides/auth/redirect-urls) to the app’s public HTTPS origin. Install the checked-in invitation and recovery [email templates](../../supabase/templates/) and configure a real SMTP service with link tracking disabled. Keep privileged provisioning credentials in a server-side secret store. See the [access runbook](local-access.md) for initial administrator setup. Mailpit and the loopback invitation command are development tooling.
