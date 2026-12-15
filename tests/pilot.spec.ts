import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/access/database.types";
import type { Outline, PublishedMap } from "../lib/courses/outline";

const password = "TrainE-Fixture24!";
const options = { auth: { persistSession: false, autoRefreshToken: false } };

async function fixture() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (
    !url ||
    !key ||
    !secret ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)
  ) {
    throw new Error("Configure local Supabase for pilot tests.");
  }
  const token = randomUUID().slice(0, 8);
  const email = (role: string) => `access-${role}-${token}@example.org`;
  const slug = `full-stack-development-${token}`;
  execFileSync(process.execPath, ["scripts/seed-access.mjs", token], {
    stdio: "pipe",
    timeout: 20000,
  });
  const service = createClient<Database>(url, secret, options);
  const { data: course } = await service.from("courses").select("id").eq("slug", slug).single();
  if (!course) throw new Error("Seed course missing.");
  const { data: draft } = await service
    .from("course_drafts")
    .select("revision, outline")
    .eq("course_id", course.id)
    .single();
  if (!draft) throw new Error("Draft missing.");
  async function signIn(role: string) {
    const api = createClient<Database>(url as string, key as string, options);
    const { data, error } = await api.auth.signInWithPassword({ email: email(role), password });
    if (error || !data.user) throw error ?? new Error("Fixture user missing.");
    return { api, id: data.user.id };
  }
  const [instructor, student, otherInstructor] = await Promise.all([
    signIn("instructor-a"),
    signIn("student-a"),
    signIn("instructor-b"),
  ]);
  return {
    service,
    course,
    slug,
    email,
    signIn,
    instructor,
    student,
    otherInstructor,
    draft,
    async publish(outline: Outline) {
      const published = await instructor.api.rpc("edit_course_draft", {
        p_course: course.id,
        p_title: "Pilot course",
        p_revision: draft.revision,
        p_outline: outline,
        p_publish: true,
      });
      expect(published.error).toBeNull();
      expect(
        (await service.from("enrollments").insert({ course_id: course.id, student_id: student.id }))
          .error,
      ).toBeNull();
    },
    async cleanup() {
      await service.from("courses").delete().eq("id", course.id);
      const { data } = await service
        .from("members")
        .select("id")
        .like("email", `access-%-${token}@example.org`);
      await Promise.all((data ?? []).map(({ id }) => service.auth.admin.deleteUser(id)));
    },
  };
}

test("manual assignment review, resubmission, XP, and next-level access", async ({
  browser,
  baseURL,
}) => {
  const f = await fixture();
  const learner = await browser.newPage({ baseURL });
  const teacher = await browser.newPage({ baseURL });
  async function signIn(page: typeof learner, role: string) {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(f.email(role));
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).not.toHaveURL(/sign-in/);
  }
  try {
    const assignment = randomUUID();
    const first = randomUUID();
    const next = randomUUID();
    await f.publish([
      {
        id: randomUUID(),
        title: "Build and ship",
        levels: [
          {
            id: first,
            title: "Submit your project",
            activities: [
              {
                id: assignment,
                title: "Repository review",
                kind: "assignment",
                required: true,
                manual: { brief: "Share a working project.", rubric: "Include a README.", xp: 12 },
              },
            ],
          },
          { id: next, title: "Next level", activities: [] },
        ],
      },
    ]);
    await Promise.all([signIn(learner, "student-a"), signIn(teacher, "instructor-a")]);
    const coursePath = `/courses/${f.slug}`;
    await learner.goto(coursePath);
    await learner
      .getByRole("region", { name: "Course route" })
      .getByRole("button", { name: /^Repository review/ })
      .click();
    await learner.getByLabel("Repository link").fill("https://example.org/project");
    await learner.getByRole("button", { name: "Submit assignment" }).click();
    await expect(learner.getByText("Waiting for instructor review").first()).toBeVisible();
    expect((await learner.goto(`${coursePath}/levels/${next}`))?.status()).toBe(404);
    expect(
      (await f.otherInstructor.api.rpc("instructor_assignment_reviews", { p_course: f.course.id }))
        .error?.code,
    ).toBe("42501");
    const reviewsPath = `/instructor/courses/${f.slug}/reviews`;
    await teacher.goto(reviewsPath);
    await teacher.getByLabel("Feedback").fill("Please include setup instructions.");
    await teacher.getByRole("button", { name: "Request changes" }).click();
    await expect(teacher.getByText(/Changes requested/)).toBeVisible();
    await learner.goto(coursePath);
    await learner
      .getByRole("region", { name: "Course route" })
      .getByRole("button", { name: /^Repository review/ })
      .click();
    await expect(learner.getByText("Please include setup instructions.")).toBeVisible();
    await learner.getByLabel("Evidence").fill("Added setup instructions.");
    await learner.getByRole("button", { name: "Resubmit assignment" }).click();
    await expect(learner.getByText("Waiting for instructor review").first()).toBeVisible();
    await teacher.reload();
    await teacher.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(teacher.getByText(/Approved/)).toBeVisible();
    expect((await learner.goto(`${coursePath}/levels/${next}`))?.status()).toBe(200);
    const { data } = await f.student.api.rpc("student_course", { p_course: f.course.id });
    expect((data as PublishedMap).milestones[0].levels[0].completed).toBe(true);
    expect((await f.student.api.from("xp_awards").select("xp,source_kind")).data).toEqual([
      { xp: 12, source_kind: "assignment" },
    ]);
  } finally {
    await Promise.all([learner.close(), teacher.close()]);
    await f.cleanup();
  }
});

test("mixed grading and a timed test finish through the worker", async () => {
  test.setTimeout(100_000);
  const f = await fixture();
  try {
    const level = randomUUID();
    const mixed = randomUUID();
    const timed = randomUUID();
    const quiz = randomUUID();
    const timedQuiz = randomUUID();
    const codeId = randomUUID();
    const controls = {
      xp: 20,
      durationMinutes: 1,
      attemptLimit: 1,
      passPercent: 80,
      sampleRuns: false,
      release: "score" as const,
    };
    await f.publish([
      {
        id: randomUUID(),
        title: "Graded work",
        levels: [
          {
            id: level,
            title: "Assessments",
            activities: [
              {
                id: mixed,
                title: "Mixed assignment",
                kind: "assignment",
                required: true,
                assessment: {
                  questions: [
                    {
                      id: quiz,
                      type: "short_answer",
                      prompt: "Type yes",
                      points: 3,
                      acceptedAnswers: ["yes"],
                    },
                  ],
                },
                evaluation: {
                  ...controls,
                  coding: [
                    {
                      id: codeId,
                      title: "Echo",
                      kind: "coding",
                      required: true,
                      points: 2,
                      coding: {
                        statement: "Echo your input",
                        constraints: "",
                        starter: "",
                        xp: 0,
                        hintXpCost: 0,
                        samples: [{ input: "abc", output: "abc" }],
                        hidden: [
                          { input: "only judged privately", output: "only judged privately" },
                        ],
                      },
                    },
                  ],
                },
              },
              {
                id: timed,
                title: "Timed test",
                kind: "test",
                required: true,
                assessment: {
                  questions: [
                    {
                      id: timedQuiz,
                      type: "short_answer",
                      hint: "Use three letters.",
                      hintXpCost: 2,
                      prompt: "Type yes",
                      points: 3,
                      acceptedAnswers: ["yes"],
                    },
                  ],
                },
                evaluation: { ...controls, coding: [] },
              },
              {
                id: codeId,
                title: "Standalone practice",
                kind: "coding",
                required: false,
                coding: {
                  statement: "Echo input.",
                  constraints: "",
                  starter: "",
                  xp: 0,
                  hintXpCost: 0,
                  samples: [{ input: "sample", output: "sample" }],
                  hidden: [{ input: "demo", output: "demo" }],
                },
              },
            ],
          },
        ],
      },
    ]);
    const api = f.student.api;
    const args = { p_course: f.course.id, p_level: level, p_activity: mixed };
    const map = await api.rpc("student_course", { p_course: f.course.id });
    expect(JSON.stringify(map.data)).not.toContain("only judged privately");
    function judge() {
      execFileSync(process.execPath, ["scripts/judge-worker.mjs", "--once"], {
        stdio: "pipe",
        timeout: 12000,
      });
    }
    async function mixedAttempt(source: string, expected: string) {
      const id = randomUUID();
      expect((await api.rpc("start_evaluation", { ...args, p_id: id })).error).toBeNull();
      const disabledRun = await api.rpc("run_evaluation_samples", {
        p_id: id,
        p_coding: codeId,
        p_source: source,
      });
      expect(disabledRun.error?.code).toBe("42501");
      const saved = await api.rpc("save_evaluation", {
        p_id: id,
        p_revision: 0,
        p_answers: { [quiz]: "yes" },
        p_code: { [codeId]: source },
        p_submit: true,
      });
      expect(saved.error).toBeNull();
      expect(saved.data).toMatchObject({ state: "grading" });
      judge();
      await expect
        .poll(async () => (await api.rpc("evaluation_history", args)).data)
        .toMatchObject([
          { id, state: expected, xp: 0 },
          ...(expected === "passed" ? [expect.objectContaining({ state: "failed" })] : []),
        ]);
      expect(JSON.stringify((await api.rpc("evaluation_history", args)).data)).not.toContain(
        "codingResults",
      );
    }
    await mixedAttempt("print('wrong');", "failed");
    await mixedAttempt("print(stdin);", "passed");
    const practiceHistory = await api.rpc("student_coding_runs", { ...args, p_activity: codeId });
    expect(practiceHistory.error).toBeNull();
    expect(practiceHistory.data).toEqual([]);

    const testArgs = { ...args, p_activity: timed };
    const id = randomUUID();
    const started = await api.rpc("start_evaluation", { ...testArgs, p_id: id });
    expect(
      (
        await api.rpc("save_evaluation", {
          p_id: id,
          p_revision: 0,
          p_answers: {},
          p_code: {},
          p_submit: true,
        })
      ).error?.code,
    ).toBe("22023");
    expect(started.error).toBeNull();
    const deadline = (started.data as { deadline: string }).deadline;
    const hintArgs = { p_attempt: id, p_item: timedQuiz, p_kind: "quiz" };
    for (const result of await Promise.all([
      api.rpc("reveal_evaluation_hint", hintArgs),
      api.rpc("reveal_evaluation_hint", hintArgs),
    ]))
      expect(result.data).toBe("Use three letters.");
    const saved = await api.rpc("save_evaluation", {
      p_id: id,
      p_revision: 0,
      p_answers: { [timedQuiz]: "yes" },
      p_code: {},
      p_submit: false,
    });
    expect(saved.error).toBeNull();
    expect(saved.data).toMatchObject({
      state: "working",
      deadline,
      answers: { [timedQuiz]: "yes" },
    });
    expect(
      (await api.rpc("start_evaluation", { ...testArgs, p_id: randomUUID() })).data,
    ).toMatchObject({ id, deadline });
    await expect
      .poll(
        async () => {
          if (Date.now() >= Date.parse(deadline)) judge();
          return (await api.rpc("evaluation_history", testArgs)).data;
        },
        { timeout: 68000, intervals: [1000, 5000] },
      )
      .toMatchObject([{ id, state: "passed", score: 3, xp: 18 }]);
    const late = await api.rpc("save_evaluation", {
      p_id: id,
      p_revision: 1,
      p_answers: { [timedQuiz]: "late" },
      p_code: {},
      p_submit: false,
    });
    expect(late.data).toMatchObject({ state: "passed", answers: { [timedQuiz]: "yes" } });
    expect(
      (await api.rpc("start_evaluation", { ...testArgs, p_id: randomUUID() })).error?.code,
    ).toBe("22023");
  } finally {
    await f.cleanup();
  }
});

test("milestone interviews gate a repeat and restore later work without awarding twice", async () => {
  const f = await fixture();
  try {
    const admin = await f.signIn("admin");
    for (const role of ["interviewer-a", "interviewer-b"]) {
      const { data, error } = await f.service.auth.admin.createUser({
        email: f.email(role),
        password,
        email_confirm: true,
      });
      expect(error).toBeNull();
      const id = data.user?.id;
      if (!id) throw new Error("Interviewer fixture missing.");
      expect(
        (await f.service.from("member_roles").insert({ member_id: id, role: "interviewer" })).error,
      ).toBeNull();
    }
    const [reviewer, other] = await Promise.all([
      f.signIn("interviewer-a"),
      f.signIn("interviewer-b"),
    ]);
    expect(
      (
        await admin.api.rpc("assign_course_interviewer", {
          p_course: f.course.id,
          p_interviewer: reviewer.id,
        })
      ).error,
    ).toBeNull();

    const first = { milestone: randomUUID(), level: randomUUID(), lesson: randomUUID() };
    const later = { milestone: randomUUID(), level: randomUUID(), lesson: randomUUID() };
    const assignment = randomUUID();
    const timed = randomUUID();
    const question = randomUUID();
    const gated: Outline[0]["levels"][0]["activities"] = [
      {
        id: assignment,
        title: "Reviewable evidence",
        kind: "assignment",
        required: true,
        manual: { brief: "Explain your work.", rubric: "Give one example.", xp: 8 },
      },
      {
        id: timed,
        title: "Milestone test",
        kind: "test",
        required: true,
        assessment: {
          questions: [
            {
              id: question,
              type: "short_answer",
              prompt: "Type yes",
              points: 1,
              acceptedAnswers: ["yes"],
            },
          ],
        },
        evaluation: {
          xp: 10,
          passPercent: 100,
          durationMinutes: 1,
          attemptLimit: 1,
          release: "score",
          sampleRuns: false,
          coding: [],
        },
      },
    ];
    await f.publish(
      [first, later].map(({ milestone, level, lesson }, index) => ({
        id: milestone,
        title: `Milestone ${index + 1}`,
        levels: [
          {
            id: level,
            title: `Level ${index + 1}`,
            activities: [
              { id: lesson, title: "Practice lesson", kind: "lesson", required: true, xp: 5 },
              ...(index === 0 ? gated : []),
            ],
          },
        ],
      })),
    );
    const learner = f.student.api;
    const map = async () => {
      const { data, error } = await learner.rpc("student_course", { p_course: f.course.id });
      expect(error).toBeNull();
      return data as PublishedMap;
    };
    const finish = (step: typeof first) =>
      learner.rpc("student_finish_lesson", {
        p_course: f.course.id,
        p_level: step.level,
        p_activity: step.lesson,
        p_mode: "button",
      });
    async function passRemaining(expectedCycle: number) {
      const args = { p_course: f.course.id, p_level: first.level };
      const review = randomUUID();
      const sent = await learner.rpc("submit_manual_assignment", {
        ...args,
        p_activity: assignment,
        p_id: review,
        p_evidence: "Example evidence.",
        p_repository: "",
      });
      expect(sent.error).toBeNull();
      const reviewed = await f.instructor.api.rpc("review_manual_assignment", {
        p_course: f.course.id,
        p_id: review,
        p_status: "approved",
        p_feedback: "Approved.",
      });
      expect(reviewed.error).toBeNull();
      const attempt = randomUUID();
      const started = await learner.rpc("start_evaluation", {
        ...args,
        p_activity: timed,
        p_id: attempt,
      });
      expect(started.error).toBeNull();
      expect(started.data).toMatchObject({ cycle: expectedCycle });
      const grade = await learner.rpc("save_evaluation", {
        p_id: attempt,
        p_revision: 0,
        p_answers: { [question]: "yes" },
        p_code: {},
        p_submit: true,
      });
      expect(grade.error).toBeNull();
      expect(grade.data).toMatchObject({ state: "passed", xp: expectedCycle === 1 ? 10 : 0 });
    }
    expect((await finish(first)).error).toBeNull();
    expect((await map()).milestones[0].interviews).toHaveLength(0);
    await passRemaining(1);
    const original = (await map()).milestones[0].interviews?.[0];
    expect(original?.state).toBe("pending");
    expect((await map()).milestones[0].interviews).toHaveLength(1);
    expect((await map()).milestones[1].levels[0].open).toBe(true);
    expect((await finish(later)).data).toEqual({ completed: true });

    const update = (id: string, p_action: string, p_feedback = "Feedback after an interview") =>
      reviewer.api.rpc("update_interview", {
        p_id: id,
        p_action,
        p_scheduled_at: null,
        p_meeting: "",
        p_feedback,
      });
    if (!original) throw new Error("Interview request missing.");
    const reject = await other.api.rpc("update_interview", {
      p_id: original.id,
      p_action: "fail",
      p_scheduled_at: null,
      p_meeting: "",
      p_feedback: "No access",
    });
    expect(reject.error?.code).toBe("42501");
    const schedule = await reviewer.api.rpc("update_interview", {
      p_id: original.id,
      p_action: "schedule",
      p_scheduled_at: "2027-01-16T10:00:00Z",
      p_meeting: "Lab 2",
      p_feedback: "",
    });
    expect(schedule.error).toBeNull();
    expect((await map()).milestones[0].interviews?.[0]).toMatchObject({ meeting: "Lab 2" });
    expect((await update(original.id, "fail")).error).toBeNull();
    expect((await update(original.id, "fail")).error).toBeNull();
    const held = await map();
    expect(held.milestones[0].interviews).toHaveLength(2);
    expect(held.milestones[0].levels[0].activities[0].completed).toBe(false);
    expect(held.milestones[1].levels[0]).toMatchObject({ open: false, held: true });
    expect(
      (await learner.rpc("student_course", { p_course: f.course.id, p_level: later.level })).data,
    ).toBeNull();

    expect((await finish(first)).data).toEqual({ completed: true });
    const repeatPending = (await map()).milestones[0];
    expect(repeatPending.interviews?.[0].state).toBe("working");
    expect(repeatPending.levels[0].activities.slice(1).map(({ completed }) => completed)).toEqual([
      false,
      false,
    ]);
    expect(repeatPending.levels[0].activities[1].submissions).toMatchObject([
      { cycle: 1, status: "approved" },
    ]);
    await passRemaining(2);
    const repeated = (await map()).milestones[0].interviews?.[0];
    expect(repeated).toMatchObject({ cycle: 2, state: "pending" });
    if (!repeated) throw new Error("Repeat interview missing.");
    expect((await update(repeated.id, "pass")).error).toBeNull();
    const restored = await map();
    expect(restored.milestones[1].levels[0]).toMatchObject({
      open: true,
      completed: true,
      held: false,
    });
    const final = restored.milestones[1].interviews?.[0];
    if (!final) throw new Error("Second milestone interview missing.");
    expect((await update(final.id, "pass")).error).toBeNull();
    expect((await map()).completed).toBe(true);
    const awards = (await learner.from("xp_awards").select("xp")).data;
    expect(awards?.map(({ xp }) => xp).sort((a, b) => a - b)).toEqual([5, 5, 8, 10]);
  } finally {
    await f.cleanup();
  }
});

test("instructor MCP client writes a previewable lesson and both exercises without publishing", async ({
  request,
  browser,
  baseURL,
}) => {
  const f = await fixture();
  const teacher = await browser.newPage({ baseURL });
  const token = `train_e_${randomBytes(32).toString("hex")}`;
  const digest = createHash("sha256").update(token).digest("hex");
  const headers = { authorization: `Bearer ${token}` };
  async function rpc(method: string, params?: unknown) {
    const response = await request.post("/api/mcp", {
      headers,
      data: { jsonrpc: "2.0", id: 1, method, params },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).result;
  }
  async function use(name: string, args: Record<string, unknown>) {
    const result = await rpc("tools/call", { name, arguments: args });
    expect(result.isError).toBeUndefined();
    return JSON.parse(result.content[0].text);
  }
  try {
    expect(
      (await f.instructor.api.rpc("configure_instructor_tools", { p_digest: digest })).error,
    ).toBeNull();
    expect((await rpc("initialize")).serverInfo.name).toContain("Train-e");
    const listed = await use("list_editable_levels", {});
    const scope = listed.find((course: { slug: string }) => course.slug === f.slug);
    expect(scope.levels.length).toBeGreaterThan(0);
    const course = f.slug;
    const levelId = scope.levels[0].id;
    const draft = await use("save_lesson_draft", {
      course,
      levelId,
      revision: scope.revision,
      title: "MCP lesson",
      html: "<button id='finish'>Finish</button>",
      css: "",
      js: "document.querySelector('#finish').onclick = () => trainE.finish();",
      xp: 9,
      finishMode: "script",
    });
    const attached = await use("attach_exercises", {
      course,
      levelId,
      lessonId: draft.lessonId,
      revision: draft.revision,
      exercises: [
        {
          kind: "quiz",
          title: "MCP quiz",
          required: true,
          assessment: {
            questions: [
              {
                id: randomUUID(),
                type: "short_answer",
                prompt: "Type yes",
                points: 5,
                acceptedAnswers: ["yes"],
              },
            ],
          },
        },
        {
          kind: "coding",
          title: "MCP code",
          required: false,
          coding: {
            statement: "Echo stdin",
            constraints: "",
            starter: "",
            xp: 15,
            hintXpCost: 0,
            samples: [{ input: "x", output: "x" }],
            hidden: [{ input: "y", output: "y" }],
          },
        },
      ],
    });
    const updated = await use("get_course_draft", { course });
    expect(updated.revision).toBe(attached.revision);
    expect(JSON.stringify(updated.outline)).toContain('"finishMode":"script"');
    expect(JSON.stringify(updated.outline)).toContain('"MCP code"');
    expect(await rpc("tools/call", { name: "publish", arguments: { course } })).toBeUndefined();
    expect(
      (await f.service.from("course_versions").select("id").eq("course_id", f.course.id)).data,
    ).toEqual([]);
    await teacher.goto("/sign-in");
    await teacher.getByLabel("Email").fill(f.email("instructor-a"));
    await teacher.getByLabel("Password", { exact: true }).fill(password);
    await teacher.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(teacher).not.toHaveURL(/sign-in/);
    await teacher.goto(attached.previewUrl);
    await expect(teacher.getByRole("button", { name: /^MCP lesson/ }).first()).toBeVisible();

    const otherToken = `train_e_${randomBytes(32).toString("hex")}`;
    expect(
      (
        await f.otherInstructor.api.rpc("configure_instructor_tools", {
          p_digest: createHash("sha256").update(otherToken).digest("hex"),
        })
      ).error,
    ).toBeNull();
    const other = await request.post("/api/mcp", {
      headers: { authorization: `Bearer ${otherToken}` },
      data: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_course_draft", arguments: { course } },
      },
    });
    expect((await other.json()).result.isError).toBe(true);
    expect(
      (await f.instructor.api.rpc("configure_instructor_tools", { p_digest: null })).error,
    ).toBeNull();
    expect(
      (
        await request.post("/api/mcp", { headers, data: { jsonrpc: "2.0", id: 3, method: "ping" } })
      ).status(),
    ).toBe(401);
  } finally {
    await teacher.close();
    await f.cleanup();
  }
});

test("pilot roster, invitation resend, progress reports, and operation logs", async ({
  browser,
  baseURL,
}) => {
  const f = await fixture();
  const page = await browser.newPage({ baseURL });
  try {
    await f.publish([
      {
        id: randomUUID(),
        title: "Pilot",
        levels: [{ id: randomUUID(), title: "First level", activities: [] }],
      },
    ]);
    const email = f.email("new-roster-member");
    const pending = f.email("pending-member");
    expect(
      (await f.service.auth.admin.createUser({ email: pending, email_confirm: false })).error,
    ).toBeNull();
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(f.email("admin"));
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).not.toHaveURL(/sign-in/);
    await page.goto("/admin/operations");
    await page
      .getByRole("combobox", { name: "Course", exact: true })
      .selectOption({ value: f.course.id }, { timeout: 8000 });
    await page
      .getByRole("textbox", { name: "Or paste one email per line" })
      .fill(`email\n${email}\n${email}`, { timeout: 8000 });
    await page.getByRole("button", { name: "Invite and enroll" }).click();
    await expect(page.getByText("Enrolled 1 of 1 students.")).toBeVisible();
    await page.getByLabel("College email").fill(pending);
    await page.getByRole("button", { name: "Resend invitation" }).click();
    await expect(page.getByText(`Invitation resent to ${pending}.`)).toBeVisible();
    const operatorRows = page.getByRole("row").filter({
      has: page.getByRole("cell", { name: f.email("admin"), exact: true }),
    });
    await expect(
      operatorRows.filter({ has: page.getByRole("cell", { name: "roster import" }) }),
    ).toBeVisible();
    await expect(
      operatorRows.filter({ has: page.getByRole("cell", { name: "invitation resend" }) }),
    ).toBeVisible();
    await page.goto(`/instructor/courses/${f.slug}/progress`);
    await expect(page.getByRole("row", { name: new RegExp(email) })).toBeVisible();
    const reports = await f.instructor.api.rpc("course_progress_report", { p_course: f.course.id });
    expect(reports.error).toBeNull();
    expect(reports.data).toEqual(expect.arrayContaining([expect.objectContaining({ email })]));
    expect((await f.student.api.rpc("admin_operational_events", {})).error?.code).toBe("42501");
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      const size = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        view: window.innerWidth,
      }));
      expect(size.scroll).toBeLessThanOrEqual(size.view);
    }
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.matches(":focus-visible"))).toBe(true);
  } finally {
    await page.close();
    await f.cleanup();
  }
});
