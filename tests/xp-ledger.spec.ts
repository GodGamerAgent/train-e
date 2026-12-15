import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/access/database.types";
import type { Outline, PublishedMap } from "../lib/courses/outline";

const fixturePassword = "TrainE-Fixture24!";

test("Step 07 XP ledger enforces unique awards, hint deductions, duplicate safety, and RLS privacy", async () => {
  test.setTimeout(60_000);
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (
    !url ||
    !key ||
    !secret ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)
  ) {
    throw new Error("Configure local Supabase in .env.local before running the XP ledger test.");
  }

  const namespace = randomUUID().slice(0, 8);
  const email = (name: string) => `access-${name}-${namespace}@example.org`;
  const slug = `full-stack-development-${namespace}`;
  const options = {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  };
  const service = createClient<Database>(url, secret, options);

  execFileSync(process.execPath, ["scripts/seed-access.mjs", namespace], {
    stdio: "pipe",
    timeout: 20_000,
  });

  const { data: course } = await service.from("courses").select("id").eq("slug", slug).single();
  if (!course) throw new Error("Seed course missing.");
  const { data: draft } = await service
    .from("course_drafts")
    .select("working_title, outline, revision")
    .eq("course_id", course.id)
    .single();
  if (!draft?.outline) throw new Error("Seed draft missing.");

  const accounts = ["admin", "student-a", "student-b", "instructor-a", "instructor-b"];
  const outline = structuredClone(draft.outline as Outline);
  const draftLevel = outline[0].levels[0];
  const lesson = draftLevel.activities.find((activity) => activity.kind === "lesson");
  const draftQuiz = draftLevel.activities.find((activity) => activity.title === "Style a simple page");
  const scriptedProblem = draftLevel.activities.find((activity) => activity.title === "Sum two numbers");
  if (!lesson || !draftQuiz?.assessment || !scriptedProblem?.coding) {
    throw new Error("Seeded lesson, quiz, and coding problem are required.");
  }
  draftQuiz.kind = "quiz";
  lesson.xp = 6;
  lesson.exercises = [
    { activityId: draftQuiz.id, required: true },
    { activityId: scriptedProblem.id, required: true },
  ];
  scriptedProblem.coding.driverCode =
    "// COURSE_JUDGE_HARNESS\n{{CODE}}\nprint(sum(...stdin.trim().split(/\\s+/).map(Number)));";
  const highValueQuizId = randomUUID();
  const highValueQuestions = Array.from({ length: 11 }, () => ({
    id: randomUUID(), type: "short_answer" as const, prompt: "Type yes", points: 1000,
    acceptedAnswers: ["yes"],
  }));
  outline[0].levels[0].activities.push({
    id: highValueQuizId, title: "High value quiz", kind: "quiz", required: false,
    assessment: { questions: highValueQuestions },
  });

  try {
    // Publish the seeded course as Instructor A
    const instructorApi = createClient<Database>(url, key, options);
    const instructorAuth = await instructorApi.auth.signInWithPassword({
      email: email("instructor-a"),
      password: fixturePassword,
    });
    expect(instructorAuth.error).toBeNull();

    const publishRes = await instructorApi.rpc("edit_course_draft", {
      p_course: course.id,
      p_title: draft.working_title,
      p_outline: outline,
      p_revision: draft.revision,
      p_publish: true,
    });
    expect(publishRes.error).toBeNull();

    // Enroll Student A and Student B on published Version 1
    const { data: members } = await service
      .from("members")
      .select("id, email")
      .in("email", [email("student-a"), email("student-b")]);
    const studentA = members?.find((m) => m.email === email("student-a"));
    const studentB = members?.find((m) => m.email === email("student-b"));
    if (!studentA || !studentB) throw new Error("Seeded students missing.");

    const enrollRes = await service.from("enrollments").insert([
      { student_id: studentA.id, course_id: course.id },
      { student_id: studentB.id, course_id: course.id },
    ]);
    expect(enrollRes.error).toBeNull();

    const studentAApi = createClient<Database>(url, key, options);
    expect(
      (
        await studentAApi.auth.signInWithPassword({
          email: email("student-a"),
          password: fixturePassword,
        })
      ).error,
    ).toBeNull();

    const studentBApi = createClient<Database>(url, key, options);
    expect(
      (
        await studentBApi.auth.signInWithPassword({
          email: email("student-b"),
          password: fixturePassword,
        })
      ).error,
    ).toBeNull();

    const courseRes = await studentAApi.rpc("student_course", { p_course: course.id });
    expect(courseRes.error).toBeNull();
    const published = courseRes.data as PublishedMap;
    const level = published.milestones[0].levels[0];
    const nextLevel = published.milestones[0].levels[1];
    expect(nextLevel.open).toBe(false);
    expect(JSON.stringify(courseRes.data)).not.toContain("COURSE_JUDGE_HARNESS");
    const finishArgs = { p_course: course.id, p_level: level.id, p_activity: lesson.id, p_mode: "button" };
    const finish = await studentAApi.rpc("student_finish_lesson", finishArgs);
    expect(finish.error).toBeNull();
    expect(finish.data).toEqual({ completed: false });
    const sumProblem = level.activities.find((a) => a.title === "Sum two numbers");
    const doubleProblem = level.activities.find((a) => a.title === "Double the input");
    const quiz = level.activities.find((a) => a.title === "Style a simple page");
    if (!sumProblem || !doubleProblem || !quiz) {
      throw new Error("Expected seeded coding problems and quiz in Level 1.");
    }

    const judgeOnce = () =>
      execFileSync(process.execPath, ["scripts/judge-worker.mjs", "--once"], {
        stdio: "pipe",
        timeout: 15_000,
      });

    const sumCode = "function sum(a, b) { return a + b; }";
    const doubleCode = "print(Number(stdin.trim()) * 2);";

    // 1. Sample run on 15 XP problem earns 0 XP
    const sampleEnqueue = await studentAApi.rpc("student_workbench_enqueue", {
      p_course: course.id,
      p_level: level.id,
      p_activity: sumProblem.id,
      p_code: sumCode,
      p_mode: "samples",
      p_language_id: 63,
    });
    expect(sampleEnqueue.error).toBeNull();
    judgeOnce();
    expect((await studentAApi.from("xp_awards").select("*")).data).toEqual([]);

    // 2. Pass the 15 XP coding problem twice -> single 15 XP award
    const firstSumEnqueue = await studentAApi.rpc("student_workbench_enqueue", {
      p_course: course.id,
      p_level: level.id,
      p_activity: sumProblem.id,
      p_code: sumCode,
      p_mode: "submit",
      p_language_id: 63,
    });
    expect(firstSumEnqueue.error).toBeNull();
    const firstSumJob = firstSumEnqueue.data as { id: string; firstSubmission: boolean };
    expect(firstSumJob.firstSubmission).toBe(true);
    judgeOnce();

    // Replay finish_workbench_job (duplicate judge completion) -> must be a no-op
    const duplicateFinish = await service.rpc("finish_workbench_job", {
      p_id: firstSumJob.id,
      p_lease: randomUUID(),
      p_verdict: "accepted",
      p_result: { status: "Accepted", passed: 3, total: 3, cases: [] },
      p_sample_results: [],
    });
    expect(duplicateFinish.error).toBeNull();

    // Second passing submission on the same 15 XP problem -> practice attempt, 0 XP
    const secondSumEnqueue = await studentAApi.rpc("student_workbench_enqueue", {
      p_course: course.id,
      p_level: level.id,
      p_activity: sumProblem.id,
      p_code: sumCode,
      p_mode: "submit",
      p_language_id: 63,
    });
    expect(secondSumEnqueue.error).toBeNull();
    expect((secondSumEnqueue.data as { firstSubmission: boolean }).firstSubmission).toBe(false);
    judgeOnce();

    // 3. Pass a different coding problem ("Double the input", 10 XP, 2 XP hint deduction)
    const codingHint = await studentAApi.rpc("student_assessment_hint", {
      p_course: course.id,
      p_level: level.id,
      p_activity: doubleProblem.id,
      p_question: doubleProblem.id,
    });
    expect(codingHint.error).toBeNull();
    const doubleEnqueue = await studentAApi.rpc("student_workbench_enqueue", {
      p_course: course.id,
      p_level: level.id,
      p_activity: doubleProblem.id,
      p_code: doubleCode,
      p_mode: "submit",
      p_language_id: 63,
    });
    expect(doubleEnqueue.error).toBeNull();
    judgeOnce();

    // 4. Pass a published quiz with a hint deduction + concurrent duplicate grading requests
    const questions = draftQuiz?.assessment?.questions ?? [];
    expect(questions).toHaveLength(2);
    const quizHint = await studentAApi.rpc("student_assessment_hint", {
      p_course: course.id,
      p_level: level.id,
      p_activity: quiz.id,
      p_question: questions[0].id,
    });
    expect(quizHint.error).toBeNull();

    const perfectAnswers = {
      [questions[0].id]: questions[0].correctOptionIds?.[0] ?? "",
      [questions[1].id]: questions[1].correctOptionIds ?? [],
    };
    const attemptId = randomUUID();
    const [gradeA, gradeB] = await Promise.all([
      studentAApi.rpc("student_grade_activity", {
        p_course: course.id,
        p_level: level.id,
        p_activity: quiz.id,
        p_answers: perfectAnswers,
        p_attempt_id: attemptId,
      }),
      studentAApi.rpc("student_grade_activity", {
        p_course: course.id,
        p_level: level.id,
        p_activity: quiz.id,
        p_answers: perfectAnswers,
        p_attempt_id: attemptId,
      }),
    ]);
    expect(gradeA.error).toBeNull();
    expect(gradeB.error).toBeNull();
    expect(gradeA.data).toEqual(gradeB.data);
    const finishedMap = await studentAApi.rpc("student_course", { p_course: course.id });
    expect(finishedMap.error).toBeNull();
    const [completedLevel, unlockedLevel] = (finishedMap.data as PublishedMap).milestones[0].levels;
    expect(completedLevel.completed).toBe(true);
    expect(completedLevel.activities.find(({ id }) => id === lesson.id)?.completed).toBe(true);
    expect(unlockedLevel.open).toBe(true);
    expect((await studentAApi.rpc("student_finish_lesson", finishArgs)).data).toEqual({ completed: true });

    // Practice re-test on the same quiz earns 0 XP
    const retest = await studentAApi.rpc("student_grade_activity", {
      p_course: course.id,
      p_level: level.id,
      p_activity: quiz.id,
      p_answers: perfectAnswers,
      p_attempt_id: randomUUID(),
    });
    expect(retest.error).toBeNull();
    expect((retest.data as { xpEarned: number; xpEligible: boolean }).xpEligible).toBe(false);
    expect((retest.data as { xpEarned: number }).xpEarned).toBe(0);

    // The coding script, attached quiz, and lesson each record their own award.
    const ledgerA = await studentAApi
      .from("xp_awards")
      .select("activity_title, source_kind, xp, hint_xp_deduction")
      .order("awarded_at", { ascending: true });
    expect(ledgerA.error).toBeNull();
    expect(ledgerA.data).toEqual([
      { activity_title: "Sum two numbers", source_kind: "coding", xp: 15, hint_xp_deduction: 0 },
      { activity_title: "Double the input", source_kind: "coding", xp: 8, hint_xp_deduction: 2 },
      {
        activity_title: "Style a simple page",
        source_kind: "assessment",
        xp: 4,
        hint_xp_deduction: 1,
      },
      { activity_title: "HTML structure walkthrough", source_kind: "lesson", xp: 6, hint_xp_deduction: 0 },
    ]);

    // 6. Verify RLS privacy: Student B cannot read Student A's ledger, and direct writes are rejected
    const ledgerB = await studentBApi.from("xp_awards").select("*");
    expect(ledgerB.error).toBeNull();
    expect(ledgerB.data).toEqual([]);
    const secondStudentJob = await studentBApi.rpc("student_workbench_enqueue", {
      p_course: course.id,
      p_level: level.id,
      p_activity: scriptedProblem.id,
      p_code: sumCode,
      p_mode: "submit",
      p_language_id: 63,
    });
    expect(secondStudentJob.error).toBeNull();
    judgeOnce();
    const secondStudentQuiz = await studentBApi.rpc("student_grade_activity", {
      p_course: course.id,
      p_level: level.id,
      p_activity: quiz.id,
      p_answers: perfectAnswers,
      p_attempt_id: randomUUID(),
    });
    expect(secondStudentQuiz.error).toBeNull();
    const beforeFinish = await studentBApi.rpc("student_course", { p_course: course.id });
    expect((beforeFinish.data as PublishedMap).milestones[0].levels[1].open).toBe(false);
    const secondFinish = await studentBApi.rpc("student_finish_lesson", finishArgs);
    expect(secondFinish.error).toBeNull();
    expect(secondFinish.data).toEqual({ completed: true });

    const highValueGrade = await studentAApi.rpc("student_grade_activity", {
      p_course: course.id,
      p_level: level.id,
      p_activity: highValueQuizId,
      p_answers: Object.fromEntries(highValueQuestions.map(({ id }) => [id, "yes"])),
      p_attempt_id: randomUUID(),
    });
    expect(highValueGrade.error).toBeNull();
    expect(highValueGrade.data).toMatchObject({ xpEarned: 11000 });
    const completeHistory = await studentAApi.rpc("student_xp_history", {});
    expect(completeHistory.error).toBeNull();
    expect(completeHistory.data).toMatchObject({
      totalXp: 11033,
      awards: expect.arrayContaining([expect.objectContaining({ xp: 11000 })]),
    });

    const forgedInsert = await studentAApi.from("xp_awards").insert({
      student_id: studentA.id,
      course_id: course.id,
      course_version_id: randomUUID(),
      level_id: level.id,
      activity_id: sumProblem.id,
      reward_key: "forged",
      source_kind: "coding",
      source_id: randomUUID(),
      course_title: "Forged",
      activity_title: "Forged",
      xp: 999,
    });
    expect(forgedInsert.error?.code).toBe("42501");
  } finally {
    await service.from("courses").delete().eq("id", course.id);
    const { data: members } = await service
      .from("members")
      .select("id")
      .in("email", accounts.map(email));
    await Promise.all((members ?? []).map(({ id }) => service.auth.admin.deleteUser(id)));
  }
});
