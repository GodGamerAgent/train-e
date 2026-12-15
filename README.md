# Train-e

Train-e is a college internship training platform. The current application supports invite-only accounts, course access management, a shared course library and level map, and in-place editing for assigned teachers with private drafts and versioned publishing. The header switches between light and dark mode.

## Run locally

Use Node.js 24 LTS with npm 11 or later. The package also accepts Node.js 26. If you use nvm, `nvm use` selects Node.js 24.

```sh
npm ci
npm run dev
```

Open [the local homepage](http://localhost:3000/) or [the component preview](http://localhost:3000/dev/components). The preview uses fixtures bundled with the page and runs independently of the auth services.

## Run authentication locally

Start the pinned Supabase CLI stack. On Apple silicon macOS 14+ or supported Linux, the CLI can run natively. A running Docker-compatible engine is the alternative. See the [local authentication runbook](docs/runbooks/local-auth.md) for first-run details.

```sh
npm run auth:start
cp .env.example .env.local
npm run auth:status -- --output-format json
```

Copy the local `PUBLISHABLE_KEY` and `SECRET_KEY` from the CLI output’s `env` object into `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` in `.env.local`. Apply application migrations before running the app against an existing stack.

```sh
npm run db:migrate
npm run dev
```

Run `npm run db:seed` in a second terminal to create the local accounts and the two-milestone Full Stack Development draft (including sample lesson blocks and a quiz). The fixture password is `TrainE-Fixture24!`. Use `access-instructor-a@example.org` to open the [course lesson builder](http://localhost:3000/courses/full-stack-development?edit=1) and publish. Use `access-admin@example.org` to manage [Users and roles](http://localhost:3000/admin/users) or add an enrollment from [Course access](http://localhost:3000/admin/access). See the [local access runbook](docs/runbooks/local-access.md) for all fixture accounts and the [MCP Connector runbook](docs/runbooks/mcp-connector.md) to run `npm run mcp:start` for a local MCP JSON-RPC server.

Run `npm run lesson:frame` in another terminal to preview and publish interactive HTML, CSS, and JavaScript lesson blocks. [Renderer setup](docs/features/interactive-lessons.md)

To try the development-only invitation command from Step 02:

```sh
npm run auth:invite -- student@example.org
```

Open the invitation in [Mailpit](http://127.0.0.1:54324/) to set a password. Choose a fresh address such as `student2@example.org` to repeat the invitation check.

Start the local JavaScript judge with `npm run judge:start` in a separate terminal. The app queues coding jobs in PostgreSQL. See the [coding problem walkthrough](docs/features/coding-problems.md#verify-with-the-local-sample).

Course coding activities open in the workbench. The administrator question bank lives at `/workbench`. Set an approved Judge0 endpoint to enable Python, C++, Java, and Python debugging. See the [workbench setup](docs/features/code-workbench.md#configure-judge0).

For the four-role pilot, run `npm run db:seed:pilot` and follow the [pilot rehearsal and operations guide](docs/runbooks/pilot.md). It covers the sample course, assignment review, timed tests, interview repeats, roster import, and restore.

## Checks

```sh
npm run lint
npm run typecheck
npm run build
npx playwright install chromium --only-shell
npm test
npm run test:auth
npm run test:access
```

On Linux CI, use `npx playwright install --with-deps chromium --only-shell` to install browser system packages. The suites use port `3000`. The auth and access suites require the migrated local Supabase stack and local environment configuration. `npm test` covers the component preview and HTML sanitizer/Markdown/grading unit checks. `npm run test:access` covers the shared course routes, editable sidebar, Visual/Raw/MCP lesson builder, quiz authoring, server-side student grading, attempt history, answer-key privacy, queued JavaScript judging, publishing, and enrollment pinning. Use `npm start` to serve a completed production build. See the [component preview](docs/features/component-preview.md#manual-verification), [authentication](docs/features/authentication.md#manual-verification), [course access](docs/features/access-management.md#manual-verification), and [lesson builder and publishing](docs/features/course-publishing.md#manual-verification) checks.

## Documentation

- [Documentation index](docs/README.md)
- [Incremental implementation prompt](Prompt.md)
- [Product implementation plan](Implemenation%20Plan.md)
