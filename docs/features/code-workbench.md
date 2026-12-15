# Coding workbench

The workbench opens when a learner selects a coding problem from a course. In a wide workspace, the Markdown question sits on the left and the code editor sits above the tabbed console on the right. Drag either divider or focus it and use the arrow keys. In a narrow workspace, the panes stack vertically. **Hide question** expands the coding area. The course outline starts collapsed on desktop coding problems. Hovering over the collapsed left rail opens the course outline as a floating overlay without shifting or resizing the coding panes, and moving the pointer outside the rail and sidebar closes it. The single manual toggle button on the rail expands or collapses the outline for mouse, keyboard, and touch users, while mobile widths keep the collapsible **Course outline** bar.

The workbench follows Train-e’s site theme. A component consumer can pass a `theme` or `customTheme` override. Both scoped `--cw-*` CSS variables and Monaco styles derive from that configuration. Monaco loads from the application’s bundled assets as the normal editor and falls back automatically to a plain textarea if Monaco fails to load. [Theme presets](../../features/code-workbench/theme/themes.ts) · [Workbench component](../../features/code-workbench/components/CodeWorkbench.tsx)

## Running and submitting

Use **Input** to enter custom stdin or select a public sample. **Run** returns stdout, available execution metrics, stderr, and compiler errors. Click a detected line number under **Errors** to jump to that line in Monaco. Use Ctrl or Cmd + Enter to run and Ctrl or Cmd + Shift + Enter to submit.

**Run samples** and **Submit** in a course use the existing PostgreSQL queue. Start the worker with `npm run judge:start`. The **Test Cases** tab shows the latest verdict and public expected and actual output. Hidden cases show only their verdict and metrics. The editor remains available for practice submissions. XP eligibility and hint deductions apply to the first full submission. Standalone bank problems use the same grading adapter and return their results directly.

## Configure Judge0

Apply the migration using `npm run db:migrate`, then set the following server-side values in `.env.local` or your deployment’s secret store. Restart both Next.js and the judge worker after changing them.

| Variable | Purpose |
| --- | --- |
| `JUDGE0_API_URL` | An approved Judge0 CE-compatible base URL. Use a trusted instance authorized to receive student submissions and grading cases. |
| `JUDGE0_API_KEY` | Optional provider token kept server-side. |
| `JUDGE0_API_KEY_HEADER` | Token header, defaulting to `X-Auth-Token`. For RapidAPI use `X-RapidAPI-Key`. |

Python 3, JavaScript/Node, C++, and Java map to Judge0 CE language IDs 71, 63, 54, and 62. The proxy submits with networking disabled, base64-encodes UTF-8, and polls an asynchronous result when the provider disables synchronous waits. Batch results are mapped by submission token. Without a configured endpoint JavaScript runs on Train-e’s bounded local interpreter, and the other languages require Judge0. [Judge0 CE API](https://ce.judge0.com/) · [Judge0 adapter](../../features/code-workbench/services/judge0.mjs)

## Python trace replay

Set breakpoints by clicking the red-dot gutter beside a line, then choose **Debug** using the current input. The server sends the instrumented Python program to Judge0 and reads the bounded trace of lines, variables, stack frames, and stdout. **Continue**, **Step forward**, **Step back**, **Restart**, and **Stop** replay those recorded states. The trace caps recording at 2,000 steps and may stop earlier at its output limit. Trace replay covers Python 3. [Tracer](../../features/code-workbench/debugger/python.ts) · [Replay controls](../../features/code-workbench/debugger/replay.ts)

## Question bank

From **Account**, open [Question bank](http://localhost:3000/workbench). Administrators can choose **Configure Question** to create a bank entry or edit an existing entry on its workbench page. The configurator supports metadata, live Markdown preview, per-language starter and driver templates, case ordering and visibility, and validated JSON import/export. Exported configuration includes private cases and drivers, so keep the downloaded file with authorized staff. Driver wrappers can insert the solution at `{{CODE}}`. Keep secrets and hidden test data in case configuration, since drivers run alongside the student’s program.

Saved bank entries are available to signed-in members. The API checks the admin role before returning or updating full configuration. Learners receive starter code and public cases only. Course instructors continue editing versioned course coding activities in the course editor. [Configuration API](../../app/api/workbench/problems/route.ts) · [Database migration](../../supabase/migrations/20261208000400_code_workbench.sql)

## Local verification

1. Apply the migration, start the app, and run `npm run judge:start` for course jobs. Sign in as an enrolled student and open a coding activity such as **Double the input** in the [Step 06 demo](http://localhost:3000/courses/full-stack-development-step06).
2. Collapse and reopen both panels. Use the theme button in Train-e’s site header and check that Monaco follows it. Enter `8` on the **Input** tab and run `print(Number(stdin) * 2)`. Expect stdout `16`.
3. Submit the solution, reload, and open **Test Cases**. The saved verdict persists, and hidden rows have status and metrics without inputs or output values.
4. As an admin, add a bank problem with a public sample and a hidden case. Save, reopen the configurator, and edit the title. As a student, verify the updated title and public sample.
5. With an approved Judge0 endpoint configured, open a Python-enabled question. Set a breakpoint, debug, and step through it to check the highlighted line and variable inspector.

The local browser suite exercises the JavaScript runner, Monaco, collapsible panes, queue, and bank authorization. Judge0 transport is checked against simulated HTTP responses, and the Python trace wrapper is exercised with a local fixture. Live Judge0 verification requires a configured provider. [Browser tests](../../tests/lesson-builder.spec.ts) · [Adapter and trace checks](../../tests/workbench-utils.spec.ts)
