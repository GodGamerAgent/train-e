# JavaScript coding problems

Assigned instructors use **Add coding problem** under an open level in the course editor. Enter the statement, constraints, starter JavaScript, sample cases, hidden grading cases, and available XP. Add an optional hint and set its deduction. A published coding problem needs a statement, at least one sample, and at least one hidden case. Use **Save draft** and **Publish** as for other activities.

The [coding workbench](code-workbench.md) is the student workspace for these activities. Students read standard input as the string `stdin` and write using `print()`. **Run samples** checks the visible samples and shows the student's output. **Submit** grades the entire solution against samples and hidden cases. The queued job persists across reloads. Verdicts include Pending, Accepted, Wrong answer, Runtime error, Time limit, and Judge unavailable. Hidden submissions show the verdict and keep the hidden inputs and outputs private.

Learners can edit their code and submit again after viewing a result. **Reset starter** restores the published starter code. An accepted first full submission records the configured XP minus the hint deduction in the server-side [XP ledger](xp-ledger.md), which displays totals and history on **Account**. Sample runs and practice submissions carry zero XP.

## Scripts

Expand **Scripts** in a coding problem to add a JavaScript judge script. Put `{{CODE}}` where the student's source should run. Without the placeholder, Train-e appends the script after the student's code. For example, this script can grade a problem that asks students to write a `double(value)` function.

```js
{{CODE}}
print(double(Number(stdin.trim())));
```

The script is saved with the publication and applied to JavaScript Run, sample runs, and full submissions. It runs with the student's code in the judge. Keep credentials out of it and put private grading inputs in **Hidden cases**.

## Start the worker

Run the migrations and start the app as described in the [local access runbook](../runbooks/local-access.md). In another terminal, start the worker.

```sh
npm run judge:start
```

The worker uses the server-side `SUPABASE_URL` and `SUPABASE_SECRET_KEY` settings. It claims jobs with a 30-second lease. If it exits in the middle of a job, another worker can reclaim the expired lease. After three expired leases, the job becomes Judge unavailable. `npm run judge:start -- --once` processes at most one queued job and exits. Use a separate worker deployment from the web application for shared environments.

The local JavaScript adapter passes one job over stdin to a separate Node process with an empty environment and file reads restricted to the judge entry point and dependencies. JavaScript runs inside a fresh QuickJS WebAssembly context for each case. The guest has input and output through `stdin` and `print()`. It receives zero filesystem or network bindings. The VM uses a 16 MiB memory limit, a 256 KiB stack limit, a 250 ms per-case interrupt budget, and an 8,000-character output limit. The parent enforces an eight-second process timeout. The child does not receive Supabase credentials. [Worker](../../scripts/judge-worker.mjs) · [Runtime](../../scripts/judge-runtime.mjs) · [QuickJS runtime API](https://github.com/justjake/quickjs-emscripten/blob/main/doc/quickjs-emscripten/classes/QuickJSRuntime.md)

## Verify with the local sample

1. Run `npm run db:seed -- step06`. Sign in as `access-instructor-a-step06@example.org` with the fixture password `TrainE-Fixture24!`. Open [the Step 06 editor](http://localhost:3000/courses/full-stack-development-step06?edit=1), select **Double the input**, and check that the samples and hidden cases are visible. Publish the draft.
2. In another session, sign in as `access-admin-step06@example.org` and use [Course access](http://localhost:3000/admin/access) to enroll `access-student-a-step06@example.org` in the course with slug `full-stack-development-step06`.
3. Sign in as the enrolled student, open [the Step 06 course](http://localhost:3000/courses/full-stack-development-step06), and select **Double the input**. Reveal the hint, enter `print(Number(stdin.trim()) * 2)`, and submit. Expect **Accepted** and **8 XP eligible**. You can leave the worker stopped first to see **Pending** survive a reload, then start the worker to grade the job.
4. Enter `print(10)` and run samples. Expect the visible sample to pass. Submit the same code and expect **Wrong answer** and **0 XP**. Submit `while (true) {}` and expect **Time limit**.

The [lesson-builder integration test](../../tests/lesson-builder.spec.ts) runs the worker one job at a time and checks persistence, hints, first-submission XP, and student access. [Judge migration](../../supabase/migrations/20261208000300_coding_judge.sql)
