import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/access/database.types";
import type { PublishedMap } from "../lib/courses/outline";

const fixturePassword = "TrainE-Fixture24!";
const origin = "http://localhost:3000";
test.use({ actionTimeout: 12_000 });

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(fixturePassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${origin}/courses`);
}

async function workbenchBounds(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error(`Expected a visible workbench element for ${locator}.`);
  return bounds;
}

async function dragDivider(page: Page, divider: Locator, horizontal: number, vertical: number) {
  await divider.scrollIntoViewIfNeeded();
  const bounds = await workbenchBounds(divider);
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + horizontal, y + vertical, { steps: 8 });
  await page.mouse.up();
}

async function setMonacoCode(page: Page, workbench: Locator, source: string) {
  const viewLines = workbench.locator(".monaco-editor .view-lines");
  await expect(viewLines).toBeVisible({ timeout: 15_000 });
  await viewLines.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText(source);
}

test("lesson builder workflow across desktop and phone with Visual, Raw, MCP, quizzes, and privacy", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (
    !url ||
    !key ||
    !secret ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)
  ) {
    throw new Error(
      "Configure local Supabase in .env.local before running the lesson builder suite.",
    );
  }

  const namespace = randomUUID().slice(0, 8);
  const email = (name: string) => `access-${name}-${namespace}@example.org`;
  const slug = `full-stack-development-${namespace}`;
  const coursePath = `/courses/${slug}`;
  const options = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  };
  const service = createClient<Database>(url, secret, options);
  execFileSync(process.execPath, ["scripts/seed-access.mjs", namespace], {
    stdio: "pipe",
    timeout: 20_000,
  });

  const { data: course } = await service.from("courses").select("id").eq("slug", slug).single();
  if (!course) throw new Error("Seed course missing.");
  const { data: studentMember } = await service
    .from("members")
    .select("id")
    .eq("email", email("student-a"))
    .single();
  if (!studentMember) throw new Error("Seed student-a missing.");

  const accounts = ["admin", "student-a", "student-b", "instructor-a", "instructor-b"];
  const contexts: BrowserContext[] = [];
  const bankSlug = `unicode-${namespace}`;

  try {
    const teacherCtx = await browser.newContext({
      baseURL: origin,
      viewport: { width: 1280, height: 800 },
    });
    contexts.push(teacherCtx);
    const teacher = await teacherCtx.newPage();
    await signIn(teacher, email("instructor-a"));
    await teacher.goto(coursePath);

    // Reveal teacher editing tools in the same course page
    await teacher.getByRole("button", { name: "Edit course" }).click();
    const sidebar = teacher.getByRole("navigation", { name: "Course outline" });

    // 1. Add a milestone and level from the sidebar, reorder to verify controls
    await sidebar.getByRole("button", { name: "Add milestone" }).click();
    await teacher.getByLabel("Milestone title").fill("Backend & APIs");
    await expect(
      sidebar.getByRole("button", { name: "Backend & APIs", exact: true }),
    ).toBeVisible();

    await sidebar.getByRole("button", { name: "Add level" }).last().click();
    await teacher.getByLabel("Level title").fill("HTTP & REST basics");
    await expect(
      sidebar.getByRole("button", { name: "HTTP & REST basics", exact: true }),
    ).toBeVisible();

    // Also add a new lesson and quiz directly inside Level 1 ("Build a first page") so enrolled students can open them immediately
    await sidebar.getByRole("button", { name: "Expand Web foundations", exact: true }).click();
    const level1AddSection = sidebar.getByRole("region", {
      name: "Add items to Build a first page",
    });
    await level1AddSection.getByRole("button", { name: "Add lesson" }).click();
    await teacher.getByLabel("Lesson title").fill("Mixed Visual & Raw Lesson");

    // 2. Build lesson using Visual blocks (callout, table, code, divider)
    const insertBar = teacher.getByRole("region", { name: "Insert lesson block" });
    await insertBar.getByRole("button", { name: "+ Callout" }).click();
    await teacher.getByLabel("Callout title").fill("Visual Callout");
    await teacher.getByLabel("Callout text").fill("Created without writing any code.");

    await insertBar.getByRole("button", { name: "+ Table" }).click();
    await insertBar.getByRole("button", { name: "+ Divider" }).click();
    await insertBar.getByRole("button", { name: "+ Code example" }).click();

    await expect(teacher.getByLabel("Callout title")).toHaveValue("Visual Callout");

    // 3. Switch to Raw mode, mix Markdown + allowlisted HTML + disallowed <script>, verify canvas updates & hand-written source survives return to Visual
    await teacher.getByRole("button", { name: "Raw", exact: true }).click();
    const rawEditor = teacher.getByLabel("Lesson source");
    await expect(teacher.getByRole("region", { name: "Live lesson canvas" })).toHaveCount(0);
    const existingRaw = await rawEditor.inputValue();
    const handWrittenHtml = `<aside data-callout="tip"><strong>Safe HTML tip</strong> with <a href="https://developer.mozilla.org" target="_blank">MDN</a></aside>`;
    const handWrittenMd = `Here is **hand-written Markdown** with \`inlineCode()\`.`;
    const unsafeAttempt = `<script>window.__xss = 1;</script><img src="/full-stack-course.webp" alt="Safe image" onerror="window.__xss = 2" />`;

    await rawEditor.fill(
      `${existingRaw}\n\n${handWrittenHtml}\n\n${handWrittenMd}\n\n${unsafeAttempt}`,
    );

    await teacher.getByRole("button", { name: "Render", exact: true }).click();
    const livePreview = teacher.getByRole("region", { name: "Live lesson canvas" });
    await expect(livePreview.getByText("Safe HTML tip")).toBeVisible();
    await expect(livePreview.getByText("hand-written Markdown")).toBeVisible();
    await expect(livePreview.getByText("inlineCode()")).toBeVisible();
    await expect(teacher.getByText(/Unsupported HTML filtered by the allowlist/)).toBeVisible();
    expect(
      await teacher.evaluate(() => (window as unknown as { __xss?: number }).__xss),
    ).toBeUndefined();

    // Switch back to Visual mode and confirm hand-written HTML and Markdown blocks are preserved verbatim
    await teacher.getByRole("button", { name: "Visual", exact: true }).click();
    await expect(teacher.getByText("Safe HTML tip")).toBeVisible();
    await expect(teacher.getByText("hand-written Markdown")).toBeVisible();

    // 4. Test MCP Connector: check connection status, propose changes, review, and apply to draft
    await teacher.getByRole("button", { name: "MCP Connector" }).click();
    const mcpPanel = teacher.getByRole("region", { name: "MCP Connector" });
    await expect(mcpPanel).toBeVisible();
    await mcpPanel.getByLabel("Drafting prompt for MCP").fill("Summarize semantic landmarks");
    await mcpPanel.getByRole("button", { name: "Propose draft changes" }).click();
    const proposalPanel = mcpPanel.getByRole("region", { name: "Proposed MCP changes" });
    await expect(proposalPanel).toBeVisible();
    await proposalPanel.getByRole("button", { name: "Apply to draft" }).click();
    await teacher.getByRole("button", { name: "Render", exact: true }).click();
    await expect(
      teacher.getByRole("heading", { name: "Summarize semantic landmarks", exact: true }),
    ).toBeVisible();

    await teacher.getByRole("button", { name: "Visual", exact: true }).click();
    await insertBar.getByRole("button", { name: "+ Interactive lesson", exact: true }).click();
    await teacher.getByLabel("HTML source", { exact: true }).fill(
      '<button id="change">Change text</button><button id="finish">Finish in lesson</button><p id="result">Ready</p>',
    );
    const sourceLanguage = teacher.getByRole("group", { name: "Lesson source language" });
    await sourceLanguage.getByRole("button", { name: "CSS", exact: true }).click();
    await teacher.getByLabel("Upload CSS file").setInputFiles({
      name: "lesson.css", mimeType: "text/css", buffer: Buffer.from("#change { color: rgb(0, 91, 200); }"),
    });
    await expect(teacher.getByLabel("CSS source")).toHaveValue("#change { color: rgb(0, 91, 200); }");
    await sourceLanguage.getByRole("button", { name: "JavaScript", exact: true }).click();
    await teacher.getByLabel("JavaScript source").fill(`
      document.getElementById('change').onclick = () => {
        let blocked = 0;
        try { window.parent.document.title; } catch { blocked++; }
        try { document.cookie; } catch { blocked++; }
        document.getElementById('result').textContent = blocked === 2 ? 'Text changed safely' : 'Isolation failed';
      };
      document.getElementById('finish').onclick = () => window.trainE.finish();
    `);
    await teacher.getByRole("button", { name: "Run preview" }).click();
    const teacherFrame = teacher.frameLocator('iframe[title="Interactive lesson"]');
    await expect(teacherFrame.getByRole("button", { name: "Change text" })).toHaveCSS("color", "rgb(0, 91, 200)");
    await teacher.getByLabel("Preview width").selectOption("phone");
    await teacherFrame.getByRole("button", { name: "Change text" }).click();
    await expect(teacherFrame.getByText("Text changed safely")).toBeVisible();
    await teacher.getByText("Lesson completion", { exact: true }).click();
    await teacher.getByLabel("Finish action").selectOption("script");

    // 5. Add a Quiz in Level 1 with Multiple Choice, Multiple Select, Short Answer, and Written Response + Preview as student
    await level1AddSection.getByRole("button", { name: "Add quiz" }).click();
    await teacher.getByLabel("Quiz title").fill("Foundations Check");

    // Edit Q1 (Multiple Choice)
    const q1 = teacher.getByRole("group", { name: "Question 1" });
    await q1.getByLabel("Question prompt").fill("Which tag defines the main content?");
    await q1.getByLabel("Question 1 option 1").fill("<main>");
    await q1.getByLabel("Question 1 option 2").fill("<marquee>");
    await q1.getByText("Option explanations", { exact: true }).click();
    await q1
      .getByLabel("Option 1 explanation (optional)")
      .fill("The main tag is a document landmark.");
    await q1
      .getByLabel("Option 2 explanation (optional)")
      .fill("The marquee tag is not a landmark.");
    await q1.getByLabel("XP deducted when the hint is used").fill("1");
    await q1
      .getByLabel("Hint (optional, student can reveal)")
      .fill("Starts with m and is a landmark.");
    await q1
      .getByLabel("Explanation (shown after checking answer)")
      .fill("MAIN_EXPLANATION_SECRET");

    // Add Q2 (Short Answer)
    const addQ = teacher.getByRole("region", { name: "Add question" });
    await addQ.getByRole("button", { name: "+ Short answer" }).click();
    const q2 = teacher.getByRole("group", { name: "Question 2" });
    await q2.getByLabel("Question prompt").fill("What HTTP code means Not Found?");
    await q2
      .getByRole("textbox", { name: "Accepted answer 1", exact: true })
      .fill("404_SECRET_ANSWER");
    await q2
      .getByLabel("Explanation (shown after checking answer)")
      .fill("404 means the resource was not found.");

    // Add Q3 (Written response with private teacher rubric)
    await addQ.getByRole("button", { name: "+ Written response" }).click();
    const q3 = teacher.getByRole("group", { name: "Question 3" });
    await q3.getByLabel("Question prompt").fill("Why should HTML use an allowlist?");
    await q3.getByLabel(/Grading rubric/).fill("PRIVATE_TEACHER_RUBRIC_TOKEN");

    await addQ.getByRole("button", { name: "+ Multiple select" }).click();
    const q4 = teacher.getByRole("group", { name: "Question 4" });
    await q4.getByLabel("Question prompt").fill("Which are semantic landmarks?");
    await q4.getByLabel("Question 4 option 1").fill("Main landmark");
    await q4.getByLabel("Question 4 option 2").fill("Navigation landmark");
    await q4.getByLabel("Question 4 option 3").fill("Generic wrapper");
    await q4.getByLabel("Mark option 1 as correct").check();
    await q4.getByLabel("Mark option 2 as correct").check();
    await q4
      .getByLabel("Explanation (shown after checking answer)")
      .fill("Main and navigation are landmarks. Select exactly those two choices.");

    // Test Preview as student on the same page
    await teacher.getByRole("button", { name: "Preview as student" }).click();
    await expect(teacher.getByText("Student preview")).toBeVisible();
    await teacher.getByLabel("<main>").check();
    await teacher.getByLabel("Your answer").fill("404_SECRET_ANSWER");
    await teacher.getByLabel("Your response").fill("To block scripts and unsafe handlers.");
    await teacher.getByRole("checkbox", { name: "Main landmark", exact: true }).check();
    await teacher.getByRole("checkbox", { name: "Navigation landmark" }).check();
    await teacher.getByRole("button", { name: "Submit" }).click();
    await expect(teacher.getByText("Auto-graded score: 4 / 4")).toBeVisible();
    await expect(teacher.getByText("Written response entered")).toBeVisible();
    await expect(teacher.getByText("Attempt history", { exact: true })).toHaveCount(0);
    await teacher.getByRole("button", { name: "Back to editor" }).click();

    await level1AddSection.getByRole("button", { name: "Add quiz" }).click();
    await teacher.getByLabel("Quiz title").fill("Question Patterns");
    await q1.getByLabel("Response type").selectOption("fill_in_the_blanks");
    await q1.getByLabel("Question prompt").fill("The ___ holds page content and ___ adds styles.");
    await q1.getByRole("button", { name: "Add blank" }).click();
    await q1.getByLabel("Accepted answers for blank 1").fill("body\nbody element");
    await q1.getByLabel("Accepted answers for blank 2").fill("CSS_PRIVATE_TEST_KEY");
    await addQ.getByRole("button", { name: "+ Match the following" }).click();
    await q2.getByLabel("Question prompt").fill("Match each tool with its task.");
    await q2.getByLabel("Item 1", { exact: true }).fill("CSS");
    await q2.getByLabel("Match 1", { exact: true }).fill("Styling");
    await q2.getByLabel("Item 2", { exact: true }).fill("HTML");
    await q2.getByLabel("Match 2", { exact: true }).fill("Structure");

    await teacher.getByRole("navigation", { name: "Course outline" })
      .getByRole("button", { name: /^Double the input/ }).click();
    await teacher.getByText("Scripts", { exact: true }).click();
    await teacher.getByLabel("JavaScript judge script").fill(
      "const scriptedIncrement = 1;\n{{CODE}}",
    );

    // 6. Save draft, reload page, verify persisted draft, then Publish
    await teacher.getByRole("button", { name: "Save draft" }).click();
    await expect(teacher.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();

    await teacher.reload();
    await teacher.getByRole("button", { name: "Edit course" }).click();
    await expect(
      teacher.getByRole("navigation", { name: "Course outline" }).getByRole("button", {
        name: "Backend & APIs",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      teacher.getByRole("navigation", { name: "Course outline" }).getByRole("button", {
        name: /^Mixed Visual & Raw Lesson/,
      }),
    ).toBeVisible();
    await expect(
      teacher.getByRole("navigation", { name: "Course outline" }).getByRole("button", {
        name: /^Foundations Check/,
      }),
    ).toBeVisible();

    await teacher.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(
      teacher.getByRole("status").filter({ hasText: "Version 1 published." }),
    ).toBeVisible();

    // Enroll Student A on the published version
    await service.from("enrollments").insert({
      student_id: studentMember.id,
      course_id: course.id,
    });

    // 7. Student verification at Desktop (1280px) AND Phone (375px) + Light & Dark mode + Privacy checks
    const studentCtx = await browser.newContext({
      baseURL: origin,
      viewport: { width: 1280, height: 800 },
    });
    contexts.push(studentCtx);
    const student = await studentCtx.newPage();
    await signIn(student, email("student-a"));
    await student.goto(coursePath);

    // No teacher tools visible to student
    await expect(student.getByRole("button", { name: "Edit course" })).toHaveCount(0);
    await expect(student.getByRole("button", { name: "Save draft" })).toHaveCount(0);
    await expect(student.getByRole("button", { name: "Publish" })).toHaveCount(0);
    expect((await student.goto(`${coursePath}?edit=1`))?.status()).toBe(404);
    await student.goto(coursePath);

    // Answer keys and private rubrics MUST NOT exist anywhere in student HTML or Data API
    const pageHtml = await student.content();
    expect(pageHtml).not.toContain("404_SECRET_ANSWER");
    expect(pageHtml).not.toContain("PRIVATE_TEACHER_RUBRIC_TOKEN");
    expect(pageHtml).not.toContain("MAIN_EXPLANATION_SECRET");
    expect(pageHtml).not.toContain("correctOptionIds");

    const studentApi = createClient<Database>(url, key, options);
    await studentApi.auth.signInWithPassword({
      email: email("student-a"),
      password: fixturePassword,
    });
    const rpcRes = await studentApi.rpc("student_course", { p_course: course.id });
    expect(rpcRes.error).toBeNull();
    const rpcText = JSON.stringify(rpcRes.data);
    expect(rpcText).toContain("Foundations Check");
    expect(rpcText).not.toContain("404_SECRET_ANSWER");
    expect(rpcText).not.toContain("PRIVATE_TEACHER_RUBRIC_TOKEN");
    expect(rpcText).not.toContain("MAIN_EXPLANATION_SECRET");
    expect(rpcText).not.toContain("correctOptionIds");
    expect(rpcText).not.toContain("The main tag is a document landmark.");
    expect(rpcText).not.toContain("Starts with m and is a landmark.");
    expect(rpcText).not.toContain("CSS_PRIVATE_TEST_KEY");
    expect(rpcText).not.toContain("scriptedIncrement");
    expect(rpcText).toContain("matchPrompts");
    expect(rpcText).toContain("matchChoices");
    expect(rpcText).not.toContain("matchPairs");
    expect(rpcText).not.toContain("rightId");

    // Open published lesson from sidebar and verify Visual + Markdown + sanitized HTML render cleanly
    const studentSidebar = student.getByRole("navigation", { name: "Course outline" });
    await studentSidebar.getByRole("button", { name: /^Mixed Visual & Raw Lesson/ }).click();
    await expect(student.getByText("Visual Callout")).toBeVisible();
    await expect(student.getByText("Safe HTML tip")).toBeVisible();
    await expect(student.getByText("hand-written Markdown")).toBeVisible();
    const studentFrame = student.frameLocator('iframe[title="Interactive lesson"]');
    await expect(studentFrame.getByText("Ready", { exact: true })).toBeVisible();
    await studentFrame.getByRole("button", { name: "Change text" }).click();
    await expect(studentFrame.getByText("Text changed safely")).toBeVisible();
    await expect(
      student.getByRole("heading", { name: "Summarize semantic landmarks", exact: true }),
    ).toBeVisible();
    await studentFrame.getByRole("button", { name: "Finish in lesson" }).click();
    await expect(student.getByRole("region", { name: "Lesson progress" })).toContainText("Lesson complete");
    await studentSidebar.getByRole("button", { name: /Course overview/ }).click();
    await expect(
      student.getByRole("region", { name: "Course route" }).getByRole("button", {
        name: /Mixed Visual & Raw Lesson.*Complete/,
      }),
    ).toBeVisible();
    expect(
      await student.evaluate(() => (window as unknown as { __xss?: number }).__xss),
    ).toBeUndefined();

    // Open published quiz, reveal hint, submit answers, verify server-side grading!
    await studentSidebar.getByRole("button", { name: /^Foundations Check/ }).click();
    await student.getByRole("button", { name: "Show hint" }).click();
    await expect(student.getByText("Starts with m and is a landmark.")).toBeVisible();

    await student.getByLabel("<main>").check();
    await student.getByLabel("Your answer").fill("404_SECRET_ANSWER");
    await student.getByLabel("Your response").fill("Allowlists prevent script execution.");
    await student.getByRole("checkbox", { name: "Main landmark", exact: true }).check();
    await student.getByRole("checkbox", { name: "Navigation landmark" }).check();
    await student.getByRole("button", { name: "Submit" }).click();
    await expect(student.getByText("Auto-graded score: 4 / 4")).toBeVisible();
    await expect(student.getByText("MAIN_EXPLANATION_SECRET")).toBeVisible();
    await expect(student.getByText("Written response saved")).toBeVisible();
    await student.getByText("Attempt history", { exact: true }).click();
    await expect(student.getByText("4 / 4 auto-graded", { exact: true })).toBeVisible();
    await expect(student.getByText("3 XP eligible from this first submission")).toBeVisible();
    await expect(student.getByText("The main tag is a document landmark.")).toBeVisible();
    await expect(student.getByText("The marquee tag is not a landmark.")).toBeVisible();
    await student.getByRole("button", { name: "Re-test", exact: true }).click();
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(
      student.getByRole("alert").filter({ hasText: "Answer every question" }),
    ).toBeVisible();
    await student.getByLabel("<main>").check();
    await student.getByLabel("Your answer").fill("404_SECRET_ANSWER");
    await student.getByLabel("Your response").fill("Allowlists prevent script execution.");
    await student.getByRole("checkbox", { name: "Main landmark", exact: true }).check();
    await student.getByRole("checkbox", { name: "Navigation landmark" }).check();
    await student.getByRole("checkbox", { name: "Generic wrapper" }).check();
    await student.getByRole("button", { name: "Submit" }).click();
    await expect(student.getByText("Auto-graded score: 2 / 4")).toBeVisible();
    await expect(student.getByText("2 / 4 auto-graded", { exact: true })).toBeVisible();
    await expect(student.getByText("Practice attempt · 0 XP")).toBeVisible();
    await expect(student.getByRole("button", { name: "See initial test" })).toHaveCount(0);
    await student.getByRole("button", { name: "Revise", exact: true }).click();
    await expect(student.getByText("Auto-graded score: 4 / 4")).toBeVisible();
    await expect(student.getByLabel("Your answer")).toBeEnabled();

    await student.reload();
    await studentSidebar.getByRole("button", { name: /^Foundations Check/ }).click();
    await expect(student.getByText("Auto-graded score: 4 / 4")).toBeVisible();
    await student.getByText("Attempt history", { exact: true }).click();
    await expect(student.getByText("4 / 4 auto-graded", { exact: true })).toBeVisible();
    await student.getByText("2 / 4 auto-graded", { exact: true }).click();
    const latestResult = student.locator(".attempt-record").filter({
      has: student.getByText("2 / 4 auto-graded", { exact: true }),
    });
    await expect(
      latestResult.getByText(
        "Main and navigation are landmarks. Select exactly those two choices.",
      ),
    ).toBeVisible();
    await studentSidebar.getByRole("button", { name: /^Question Patterns/ }).click();
    await student.getByLabel("Blank 1", { exact: true }).fill("  BODY ELEMENT  ");
    await student.getByLabel("CSS", { exact: true }).selectOption({ label: "Structure" });
    await student.getByLabel("HTML", { exact: true }).selectOption({ label: "Styling" });
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("alert").filter({ hasText: "Answer every question" })).toBeVisible();
    await student.getByLabel("Blank 2", { exact: true }).fill("css_private_test_key");
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByText("Auto-graded score: 1 / 2")).toBeVisible();
    await expect(student.getByText("CSS · ✕ Expected Styling")).toBeVisible();
    await student.getByRole("button", { name: "Revise", exact: true }).click();
    await student.getByLabel("HTML", { exact: true }).selectOption("");
    await student.getByLabel("CSS", { exact: true }).selectOption({ label: "Styling" });
    await student.getByLabel("HTML", { exact: true }).selectOption({ label: "Structure" });
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByText("Auto-graded score: 2 / 2")).toBeVisible();
    await expect(student.getByText("Practice attempt · 0 XP")).toBeVisible();
    await student.setViewportSize({ width: 320, height: 700 });
    await expect.poll(() => student.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    const level = (rpcRes.data as PublishedMap).milestones[0].levels[0];
    const quiz = level.activities.find(({ title }) => title === "Foundations Check");
    if (!quiz) throw new Error("Published quiz is missing from the student course.");
    const activityScope = { p_course: course.id, p_level: level.id, p_activity: quiz.id };
    const { data: recorded } = await service
      .from("quiz_attempts")
      .select("answers")
      .eq("student_id", studentMember.id)
      .eq("activity_id", quiz.id)
      .order("submitted_at")
      .limit(1)
      .single();
    if (!recorded) throw new Error("Expected the complete submission to be saved.");
    const retryRequest = {
      ...activityScope,
      p_answers: recorded.answers,
      p_attempt_id: randomUUID(),
    };
    const retryResults = await Promise.all([
      studentApi.rpc("student_grade_activity", retryRequest),
      studentApi.rpc("student_grade_activity", retryRequest),
    ]);
    expect(retryResults.map(({ error }) => error)).toEqual([null, null]);
    expect(retryResults[0].data).toEqual(retryResults[1].data);
    const history = await studentApi.rpc("student_quiz_attempts", activityScope);
    expect(history.error).toBeNull();
    expect(history.data).toHaveLength(3);
    expect(history.data?.[0]).toMatchObject({ id: retryRequest.p_attempt_id });
    expect(JSON.stringify(history.data)).not.toContain("PRIVATE_TEACHER_RUBRIC_TOKEN");
    expect(JSON.stringify(history.data)).not.toContain("Allowlists prevent script execution.");
    const otherStudentApi = createClient<Database>(url, key, options);
    const otherAuth = await otherStudentApi.auth.signInWithPassword({
      email: email("student-b"),
      password: fixturePassword,
    });
    if (!otherAuth.data.user) throw new Error("Second test student could not sign in.");
    const enrollment = await service.from("enrollments").insert({
      student_id: otherAuth.data.user.id,
      course_id: course.id,
    });
    expect(enrollment.error).toBeNull();
    const otherHistory = await otherStudentApi.rpc("student_quiz_attempts", activityScope);
    expect(otherHistory.error).toBeNull();
    expect(otherHistory.data).toEqual([]);

    await student.setViewportSize({ width: 1280, height: 800 });
    const coding = studentSidebar.getByRole("button", { name: /^Double the input/ });
    expect(rpcText).toContain("Double the input");
    expect(rpcText).not.toContain('"input":"-173"');
    expect(rpcText).not.toContain("Multiply the input by two before printing it.");
    const claim = await studentApi.rpc("claim_coding_job");
    expect(claim.error?.code).toBe("42501");
    const judge = () =>
      execFileSync(process.execPath, ["scripts/judge-worker.mjs", "--once"], {
        stdio: "pipe",
        timeout: 15_000,
      });
    await coding.click();
    const workbench = student.getByRole("region", { name: "Coding workbench" });
    await expect(studentSidebar).toBeHidden();
    await expect(workbench.locator(".monaco-editor")).toBeVisible({ timeout: 15_000 });
    const question = workbench.getByRole("region", { name: "Question" });
    const code = workbench.getByRole("region", { name: "Code", exact: true });
    const consolePanel = workbench.getByRole("region", { name: "Console" });
    const questionDivider = workbench.getByRole("separator", { name: "Resize question panel" });
    const consoleDivider = workbench.getByRole("separator", { name: "Resize code and console" });
    await expect(questionDivider).toHaveAttribute("aria-orientation", "vertical");
    await expect(consoleDivider).toHaveAttribute("aria-orientation", "horizontal");
    const questionBefore = await workbenchBounds(question);
    const codeBefore = await workbenchBounds(code);
    const consoleBefore = await workbenchBounds(consolePanel);
    expect(questionBefore.x).toBeLessThan(codeBefore.x);
    expect(consoleBefore.x).toBeCloseTo(codeBefore.x);
    expect(consoleBefore.y).toBeGreaterThan(codeBefore.y);
    await dragDivider(student, questionDivider, 55, 0);
    expect((await workbenchBounds(question)).width).toBeGreaterThan(questionBefore.width + 30);
    expect((await workbenchBounds(code)).width).toBeLessThan(codeBefore.width - 30);
    expect((await workbenchBounds(consolePanel)).width).toBeLessThan(consoleBefore.width - 30);
    await dragDivider(student, consoleDivider, 0, -55);
    expect((await workbenchBounds(code)).height).toBeLessThan(codeBefore.height - 30);
    expect((await workbenchBounds(consolePanel)).height).toBeGreaterThan(consoleBefore.height + 30);
    const newCodeHeight = (await workbenchBounds(code)).height;
    await consoleDivider.press("ArrowDown");
    expect((await workbenchBounds(code)).height).toBeGreaterThan(newCodeHeight);
    // Verify pin/auto-collapse and Basic editor/Use Monaco toggles are removed
    await expect(student.getByRole("button", { name: "Auto-collapse course outline" })).toHaveCount(0);
    await expect(workbench.getByRole("button", { name: /Basic editor|Use Monaco/ })).toHaveCount(0);

    // Hovering collapsed rail opens sidebar overlay without shifting or resizing coding panes
    const showOutlineButton = student.getByRole("button", { name: "Show course outline" });
    const workbenchBeforeHover = await workbenchBounds(workbench);
    const questionBeforeHover = await workbenchBounds(question);
    const codeBeforeHover = await workbenchBounds(code);
    const consoleBeforeHover = await workbenchBounds(consolePanel);
    await showOutlineButton.hover();
    await expect(studentSidebar).toBeVisible();
    expect((await workbenchBounds(studentSidebar)).x).toBeLessThan(workbenchBeforeHover.x + 15);
    expect(await workbenchBounds(workbench)).toEqual(workbenchBeforeHover);
    expect(await workbenchBounds(question)).toEqual(questionBeforeHover);
    expect(await workbenchBounds(code)).toEqual(codeBeforeHover);
    expect(await workbenchBounds(consolePanel)).toEqual(consoleBeforeHover);
    await code.hover();
    await expect(studentSidebar).toBeHidden();

    // Manual expand and collapse control still works
    await showOutlineButton.click();
    await expect(studentSidebar).toBeVisible();
    await student.getByRole("button", { name: "Collapse course outline", exact: true }).click();
    await expect(studentSidebar).toBeHidden();
    await workbench.getByRole("button", { name: "Hide question" }).click();
    await expect(question).toBeHidden();
    await workbench.getByRole("button", { name: "Show question" }).click();
    await expect(question).toBeVisible();
    await expect(workbench.getByLabel("Theme")).toHaveCount(0);
    const languagePicker = workbench.getByRole("combobox", { name: "Language" });
    await languagePicker.click();
    await expect(languagePicker).toHaveCSS("appearance", "base-select");
    await expect.poll(() => languagePicker.evaluate((picker) => picker.matches(":open"))).toBe(true);
    await student.keyboard.press("Escape");
    await student.getByRole("button", { name: "Light mode", exact: true }).click();
    await expect(workbench).toHaveCSS("background-color", "rgb(251, 252, 255)");
    await student.getByRole("button", { name: "Light mode", exact: true }).click();
    await setMonacoCode(student, workbench, "print(Number(stdin) + scriptedIncrement)");
    await workbench.getByLabel("Custom stdin").fill("17");
    await workbench.getByRole("button", { name: "Run", exact: true }).click();
    await expect(workbench.getByRole("tabpanel").getByText("18", { exact: true })).toBeVisible();
    await setMonacoCode(student, workbench, "print(10)");
    await student.getByRole("button", { name: "Run samples" }).click();
    await expect(student.getByRole("status").filter({ hasText: "Pending" })).toBeVisible();
    await student.reload();
    await coding.click();
    await expect(student.getByRole("status").filter({ hasText: "Pending" })).toBeVisible();
    judge();
    await expect(student.getByText("Sample 1 · Accepted")).toBeVisible();
    await student.getByRole("button", { name: "Show hint" }).click();
    await expect(student.getByText("Multiply the input by two before printing it.")).toBeVisible();
    await setMonacoCode(student, workbench, "print(Number(stdin.trim()) * 2)");
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("status").filter({ hasText: "Pending" })).toBeVisible();
    judge();
    await expect(student.getByText("8 XP eligible from this first submission")).toBeVisible();
    await expect(workbench.getByRole("button", { name: /See initial test|Revise|Re-test/ })).toHaveCount(0);
    await setMonacoCode(student, workbench, "print(10)");
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("status").filter({ hasText: "Pending" })).toBeVisible();
    judge();
    await expect(student.getByRole("status").filter({ hasText: "Wrong answer" })).toBeVisible();
    await expect(student.getByText("Practice attempt · 0 XP")).toBeVisible();
    await setMonacoCode(student, workbench, "while (true) {}");
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("status").filter({ hasText: "Pending" })).toBeVisible();
    judge();
    await expect(student.getByRole("status").filter({ hasText: "Time limit" })).toBeVisible();
    await expect(workbench.locator(".monaco-editor")).toContainText("while (true) {}");

    // Step 07 XP ledger: pass a 15 XP coding problem twice -> single 15 XP award
    await showOutlineButton.hover();
    await expect(studentSidebar).toBeVisible();
    await studentSidebar.getByRole("button", { name: /^Sum two numbers/ }).click();
    await expect(workbench.locator(".monaco-editor")).toBeVisible({ timeout: 15_000 });
    const sumSolution = "const [a, b] = stdin.trim().split(/\\s+/).map(Number); print(a + b);";
    await setMonacoCode(student, workbench, sumSolution);
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("status").filter({ hasText: "Pending" })).toBeVisible();
    judge();
    await expect(student.getByText("15 XP eligible from this first submission")).toBeVisible();
    // Pass the same 15 XP coding problem a second time -> practice attempt, 0 XP
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("status").filter({ hasText: "Pending" })).toBeVisible();
    judge();
    await expect(student.getByRole("status").filter({ hasText: "Accepted" })).toBeVisible();
    await expect(student.getByText("Practice attempt · 0 XP")).toBeVisible();

    // Replay finish_workbench_job on a finalized job to confirm duplicate judge completion is a no-op
    const sumActivity = level.activities.find(({ title }) => title === "Sum two numbers");
    if (!sumActivity) throw new Error("Expected seeded 15 XP coding problem.");
    const { data: sumRuns } = await studentApi.rpc("student_coding_runs", {
      p_course: course.id,
      p_level: level.id,
      p_activity: sumActivity.id,
    });
    const firstSumRun = (sumRuns as Array<{ id: string; firstSubmission: boolean }>).find(
      (run) => run.firstSubmission,
    );
    if (!firstSumRun) throw new Error("Expected first submission for Sum two numbers.");
    const duplicateFinish = await service.rpc("finish_workbench_job", {
      p_id: firstSumRun.id,
      p_lease: randomUUID(),
      p_verdict: "accepted",
      p_result: { status: "Accepted", passed: 3, total: 3, cases: [] },
      p_sample_results: [],
    });
    expect(duplicateFinish.error).toBeNull();

    // Verify Student A's XP ledger via RLS API and Account UI
    const studentLedgerRes = await studentApi
      .from("xp_awards")
      .select("activity_title, source_kind, xp, hint_xp_deduction")
      .order("awarded_at", { ascending: false });
    expect(studentLedgerRes.error).toBeNull();
    expect(studentLedgerRes.data).toHaveLength(4);
    expect(studentLedgerRes.data?.filter((row) => row.activity_title === "Sum two numbers")).toEqual([
      { activity_title: "Sum two numbers", source_kind: "coding", xp: 15, hint_xp_deduction: 0 },
    ]);
    expect(studentLedgerRes.data?.filter((row) => row.activity_title === "Double the input")).toEqual([
      { activity_title: "Double the input", source_kind: "coding", xp: 8, hint_xp_deduction: 2 },
    ]);
    expect(studentLedgerRes.data?.filter((row) => row.activity_title === "Foundations Check")).toEqual([
      { activity_title: "Foundations Check", source_kind: "assessment", xp: 3, hint_xp_deduction: 1 },
    ]);
    expect(studentLedgerRes.data?.filter((row) => row.activity_title === "Question Patterns")).toEqual([
      { activity_title: "Question Patterns", source_kind: "assessment", xp: 1, hint_xp_deduction: 0 },
    ]);

    // Students cannot read another student's ledger or write directly to xp_awards
    const otherLedgerRes = await otherStudentApi.from("xp_awards").select("*");
    expect(otherLedgerRes.error).toBeNull();
    expect(otherLedgerRes.data).toEqual([]);
    const directInsert = await studentApi.from("xp_awards").insert({
      student_id: studentMember.id,
      course_id: course.id,
      course_version_id: randomUUID(),
      level_id: level.id,
      activity_id: sumActivity.id,
      reward_key: "forged",
      source_kind: "coding",
      source_id: randomUUID(),
      course_title: "Forged",
      activity_title: "Forged",
      xp: 999,
    });
    expect(directInsert.error?.code).toBe("42501");

    // Check Account page shows actual XP total (15 + 8 + 3 + 1 = 27 XP) and award history
    await student.goto("/account");
    const xpLedger = student.getByRole("region", { name: "XP ledger" });
    await expect(xpLedger).toBeVisible();
    await expect(xpLedger.getByText("27 XP", { exact: true })).toBeVisible();
    const historyItems = xpLedger.getByRole("list", { name: "XP award history" }).getByRole("listitem");
    await expect(historyItems).toHaveCount(4);
    await expect(historyItems.filter({ hasText: "Sum two numbers" })).toHaveCount(1);
    await expect(historyItems.filter({ hasText: "Sum two numbers" })).toContainText("+15 XP");
    await expect(historyItems.filter({ hasText: "Double the input" })).toContainText("+8 XP");
    await expect(historyItems.filter({ hasText: "Double the input" })).toContainText("−2 XP hint");
    await expect(historyItems.filter({ hasText: "Foundations Check" })).toContainText("+3 XP");
    await expect(historyItems.filter({ hasText: "Foundations Check" })).toContainText("−1 XP hint");
    await expect(historyItems.filter({ hasText: "Question Patterns" })).toContainText("+1 XP");

    // Return to course coding problem for narrow-screen workbench check
    await student.goto(coursePath);
    await studentSidebar.getByRole("button", { name: /^Double the input/ }).click();

    // Verify phone width (375px): collapsible mobile outline works and zero horizontal overflow
    await student.setViewportSize({ width: 375, height: 667 });
    await expect(questionDivider).toHaveAttribute("aria-orientation", "horizontal");
    const narrowQuestion = await workbenchBounds(question);
    const narrowCode = await workbenchBounds(code);
    expect(narrowQuestion.x).toBeCloseTo(narrowCode.x);
    expect(narrowQuestion.y).toBeLessThan(narrowCode.y);
    await dragDivider(student, questionDivider, 0, 40);
    expect((await workbenchBounds(question)).height).toBeGreaterThan(narrowQuestion.height + 20);
    await expect.poll(() => student.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    const mobileToggle = student.getByRole("button", { name: /Course outline/ });
    await expect(mobileToggle).toBeVisible();
    await expect(mobileToggle).toHaveAttribute("aria-expanded", "false");
    await mobileToggle.click();
    await expect(mobileToggle).toHaveAttribute("aria-expanded", "true");
    await expect(studentSidebar).toBeVisible();
    await studentSidebar.getByRole("button", { name: /^Mixed Visual & Raw Lesson/ }).click();
    await expect(mobileToggle).toHaveAttribute("aria-expanded", "false");
    const lessonImage = student.getByRole("img", { name: "Safe image" });
    await expect(lessonImage).toBeVisible();
    expect(
      await lessonImage.evaluate((image) => image.getBoundingClientRect().right),
    ).toBeLessThanOrEqual(375);
    await studentFrame.getByRole("button", { name: "Change text" }).click();
    await expect(studentFrame.getByText("Text changed safely")).toBeVisible();

    for (const width of [320, 375, 768, 1024, 1440]) {
      await student.setViewportSize({ width, height: 700 });
      await expect
        .poll(() => student.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);

      await teacher.setViewportSize({ width, height: 700 });
      await expect
        .poll(() => teacher.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
    }

    // Verify theme toggle switches cleanly between dark and light mode
    const theme = student.getByRole("button", { name: "Light mode", exact: true });
    await theme.click();
    await expect(student.locator("html")).toHaveAttribute("data-theme", "light");
    await theme.click();
    await expect(student.locator("html")).toHaveAttribute("data-theme", "dark");

    const adminContext = await browser.newContext({ baseURL: origin });
    contexts.push(adminContext);
    const admin = await adminContext.newPage();
    await admin.goto("/sign-in");
    await admin.getByLabel("Email address").fill(email("admin"));
    await admin.getByLabel("Password", { exact: true }).fill(fixturePassword);
    await admin.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(admin).toHaveURL(`${origin}/account`);
    await admin.goto("/workbench");
    await admin.getByRole("button", { name: "Configure Question" }).click();
    const dialog = admin.getByRole("dialog", { name: "Configure question" });
    const definition = {
      title: "Unicode echo",
      slug: bankSlug,
      difficulty: "Easy",
      tags: ["strings"],
      statement: "**Echo** the input.",
      constraints: "UTF-8.",
      timeMs: 1000,
      memoryMb: 64,
      templates: {
        javascript: { starterCode: "print(stdin.trim())", driverCode: "// PRIVATE_DRIVER" },
      },
      cases: [
        { input: "café", expectedOutput: "café", isHidden: false },
        { input: "PRIVATE_INPUT", expectedOutput: "PRIVATE_INPUT", isHidden: true },
      ],
    };
    await dialog.getByLabel("Import JSON").setInputFiles({
      name: "echo.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(definition)),
    });
    await expect(
      dialog.getByRole("region", { name: "Problem preview" }).getByText("Echo", { exact: true }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Save question" }).click();
    await expect(admin).toHaveURL(`${origin}/workbench/${bankSlug}`);
    await admin.getByRole("button", { name: "Configure Question" }).click();
    await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Unicode echo");
    await dialog.getByLabel("Title", { exact: true }).fill("Unicode echo exercise");
    await dialog.getByRole("button", { name: "Save question" }).click();
    await expect(admin.getByRole("heading", { name: "Unicode echo exercise" })).toBeVisible();
    const { data: bankProblem } = await service
      .from("workbench_problems")
      .select("id")
      .eq("slug", bankSlug)
      .single();
    if (!bankProblem) throw new Error("Expected the saved question in PostgreSQL.");
    const publicRead = await student.request.get(`/api/workbench/problems?id=${bankProblem.id}`);
    expect(publicRead.ok()).toBe(true);
    const publicBody = await publicRead.text();
    expect(publicBody).toContain("café");
    expect(publicBody).not.toContain("PRIVATE_DRIVER");
    expect(publicBody).not.toContain("PRIVATE_INPUT");
    expect(
      (await student.request.get(`/api/workbench/problems?id=${bankProblem.id}&edit=1`)).status(),
    ).toBe(403);
    const privateSubmit = await student.request.post("/api/workbench/submit", {
      data: { problemId: bankProblem.id, languageId: 63, sourceCode: "print(stdin.trim())" },
    });
    expect(privateSubmit.ok()).toBe(true);
    const privateResult = await privateSubmit.json();
    expect(privateResult).toMatchObject({ status: "Accepted", passed: 2, total: 2 });
    expect(JSON.stringify(privateResult)).not.toContain("PRIVATE_INPUT");
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await service.from("workbench_problems").delete().eq("slug", bankSlug);
    await service.from("courses").delete().eq("id", course.id);
    const { data: members } = await service
      .from("members")
      .select("id")
      .in("email", accounts.map(email));
    await Promise.all((members ?? []).map(({ id }) => service.auth.admin.deleteUser(id)));
  }
});
