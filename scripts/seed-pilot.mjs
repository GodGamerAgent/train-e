import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const {
  SUPABASE_URL: url,
  SUPABASE_SECRET_KEY: secret,
  SUPABASE_PUBLISHABLE_KEY: key,
} = process.env;
if (
  !url ||
  !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname) ||
  !secret ||
  !key ||
  process.env.TRAIN_E_COLLEGE_EMAIL_DOMAIN !== "example.org"
) {
  throw new Error("Use the local Supabase pilot database with the example.org fixture domain.");
}
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(url, secret, options);
const password = "TrainE-Fixture24!";
const slug = "full-stack-development-pilot";
const reviewerEmail = "access-interviewer-pilot@example.org";

function data(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

async function session(role) {
  const api = createClient(url, key, options);
  const { user } = data(
    await api.auth.signInWithPassword({ email: `access-${role}-pilot@example.org`, password }),
  );
  return { api, user };
}

execFileSync(process.execPath, ["scripts/seed-access.mjs", "pilot"], { stdio: "pipe" });
const course = data(await service.from("courses").select("id").eq("slug", slug).single());
const draft = data(
  await service.from("course_drafts").select("revision").eq("course_id", course.id).single(),
);
if (draft.revision === 0) {
  const { api } = await session("instructor-a");
  const id = randomUUID;
  const quiz = (prompt, answer, points = 5) => ({
    id: id(),
    type: "short_answer",
    prompt,
    acceptedAnswers: [answer],
    points,
  });
  const echo = {
    statement: "Print the input as it was supplied.",
    constraints: "One line of text.",
    starter: "// Use print() and stdin",
    xp: 15,
    hintXpCost: 0,
    samples: [{ input: "welcome", output: "welcome" }],
    hidden: [{ input: "platform", output: "platform" }],
  };
  const exerciseQuiz = {
    id: id(),
    title: "HTML landmark",
    kind: "quiz",
    required: false,
    assessment: { questions: [quiz("Type the HTML landmark for the main content.", "main")] },
  };
  const exerciseCode = {
    id: id(),
    title: "Echo the station name",
    kind: "coding",
    required: false,
    coding: echo,
  };
  const grading = {
    xp: 10,
    passPercent: 70,
    durationMinutes: 1,
    attemptLimit: 2,
    release: "immediate",
    sampleRuns: true,
    coding: [],
  };
  const outline = [
    {
      id: id(),
      title: "Web Foundations",
      levels: [
        {
          id: id(),
          title: "Build and test a first page",
          activities: [
            {
              id: id(),
              title: "Landmarks and practice",
              kind: "lesson",
              required: true,
              xp: 10,
              finishMode: "script",
              exercises: [exerciseQuiz, exerciseCode].map(({ id }) => ({
                activityId: id,
                required: true,
              })),
              blocks: [
                {
                  id: id(),
                  type: "interactive",
                  files: {
                    html: '<h2>HTML landmarks</h2><p>A main landmark wraps a page’s unique content.</p><button id="quiz">Open quiz</button> <button id="code">Open coding exercise</button> <button id="finish">Finish lesson</button>',
                    css: "button { border-radius: 8px; padding: .5rem; }",
                    js: `document.getElementById('quiz').onclick = () => trainE.openExercise(${JSON.stringify(exerciseQuiz.id)});
document.getElementById('code').onclick = () => trainE.openExercise(${JSON.stringify(exerciseCode.id)});
document.getElementById('finish').onclick = () => trainE.finish();`,
                  },
                },
              ],
            },
            exerciseQuiz,
            exerciseCode,
            {
              id: id(),
              title: "Review your project",
              kind: "assignment",
              required: true,
              manual: {
                brief: "Submit a link to your example page or a short description of your work.",
                rubric: "Identify the main landmark and explain how you tested it.",
                xp: 8,
              },
            },
            {
              id: id(),
              title: "Page structure checkpoint",
              kind: "assignment",
              required: true,
              evaluation: {
                ...grading,
                coding: [
                  {
                    id: id(),
                    title: "Return the message",
                    kind: "coding",
                    required: true,
                    points: 5,
                    coding: { ...echo, xp: 0 },
                  },
                ],
              },
              assessment: { questions: [quiz("What language styles a web page?", "CSS")] },
            },
            {
              id: id(),
              title: "One-minute foundations test",
              kind: "test",
              required: true,
              evaluation: { ...grading, sampleRuns: false },
              assessment: { questions: [quiz("What language structures a web page?", "HTML")] },
            },
          ],
        },
      ],
    },
    {
      id: id(),
      title: "Full Stack Applications",
      levels: [
        {
          id: id(),
          title: "Start your server",
          activities: [
            {
              id: id(),
              title: "Trace a request",
              kind: "lesson",
              required: true,
              xp: 5,
              blocks: [
                {
                  id: id(),
                  type: "text",
                  text: "A web server receives a request and sends a response.",
                },
              ],
            },
          ],
        },
      ],
    },
  ];
  data(
    await api.rpc("edit_course_draft", {
      p_course: course.id,
      p_title: "Full Stack Development Pilot",
      p_revision: draft.revision,
      p_outline: outline,
      p_publish: false,
    }),
  );
}
const reviewerRecord = data(
  await service.from("members").select("id").eq("email", reviewerEmail).maybeSingle(),
);
const reviewer =
  reviewerRecord?.id ??
  data(await service.auth.admin.createUser({ email: reviewerEmail, password, email_confirm: true }))
    .user.id;
data(
  await service
    .from("member_roles")
    .upsert({ member_id: reviewer, role: "interviewer" }, { ignoreDuplicates: true }),
);
const { api: admin } = await session("admin");
data(
  await admin.rpc("assign_course_interviewer", { p_course: course.id, p_interviewer: reviewer }),
);
data(
  await admin.rpc("enroll_roster_member", {
    p_course: course.id,
    p_email: "access-student-a-pilot@example.org",
  }),
);
console.log(
  `Pilot course ready at /courses/${slug}. Sign in as the pilot instructor to review the draft and publish it.`,
);
