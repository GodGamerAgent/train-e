import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const {
  SUPABASE_URL: url,
  SUPABASE_SECRET_KEY: key,
  TRAIN_E_COLLEGE_EMAIL_DOMAIN: domain,
} = process.env;
const namespace = process.argv[2] ?? "";
if (
  !url ||
  !URL.canParse(url) ||
  !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname) ||
  !key ||
  domain !== "example.org"
) {
  throw new Error(
    "The local fixtures require a local Supabase stack and TRAIN_E_COLLEGE_EMAIL_DOMAIN=example.org.",
  );
}
if (process.argv.length > 3 || (namespace && !/^[a-z0-9]{1,16}$/.test(namespace))) {
  throw new Error("Use npm run db:seed, optionally followed by -- and an alphanumeric namespace.");
}

const password = "TrainE-Fixture24!";
const suffix = namespace ? `-${namespace}` : "";
const courseSlug = `full-stack-development${suffix}`;
const client = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const addresses = [
  ["admin", "admin"],
  ["student-a", "student"],
  ["student-b", "student"],
  ["instructor-a", "instructor"],
  ["instructor-b", "instructor"],
];

function check(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

const existing = new Map();
for (let page = 1; ; page += 1) {
  const { users } = check(
    await client.auth.admin.listUsers({ page, perPage: 200 }),
    "Read local fixtures",
  );
  for (const user of users) existing.set(user.email, user.id);
  if (users.length < 200) break;
}

let assignedInstructor;
for (const [name, role] of addresses) {
  const email = `access-${name}${suffix}@example.org`;
  let id = existing.get(email);
  if (!id) {
    const { user } = check(
      await client.auth.admin.createUser({ email, password, email_confirm: true }),
      `Create ${email}`,
    );
    id = user.id;
  }
  check(
    await client
      .from("member_roles")
      .upsert({ member_id: id, role }, { onConflict: "member_id,role", ignoreDuplicates: true }),
    `Grant ${role}`,
  );
  if (name === "instructor-a") assignedInstructor = id;
  console.log(`${email} · ${role}`);
}

const title = "Full Stack Development";
check(
  await client
    .from("courses")
    .upsert({ slug: courseSlug, title }, { onConflict: "slug", ignoreDuplicates: true }),
  "Seed course",
);
const { id: courseId } = check(
  await client.from("courses").select("id").eq("slug", courseSlug).single(),
  "Read seeded course",
);

const optSemantic = randomUUID();
const optDiv = randomUUID();
const optSpan = randomUUID();
const optAriaLabel = randomUUID();
const optAriaLabelledBy = randomUUID();
const optDataColor = randomUUID();

const level = (levelTitle, ...activities) => ({ id: randomUUID(), title: levelTitle, activities });
const outline = [
  {
    id: randomUUID(),
    title: "Web foundations",
    levels: [
      level(
        "Build a first page",
        {
          id: randomUUID(),
          title: "HTML structure walkthrough",
          kind: "lesson",
          required: true,
          blocks: [
            {
              id: randomUUID(),
              type: "heading",
              level: 2,
              text: "Start with semantic document landmarks",
            },
            {
              id: randomUUID(),
              type: "text",
              text: "Every web page starts with clear structural landmarks so browsers, search engines, and assistive tools understand how regions relate to one another.",
            },
            {
              id: randomUUID(),
              type: "list",
              ordered: false,
              items: [
                "Use <header> for top-level branding and navigation.",
                "Wrap the core page content inside a single <main> landmark.",
                "Group related links inside <nav> with a clear aria-label.",
              ],
            },
            {
              id: randomUUID(),
              type: "code",
              language: "html",
              code: '<header>\n  <nav aria-label="Primary">\n    <a href="/courses">Courses</a>\n  </nav>\n</header>\n<main>\n  <h1>Welcome to Train-e</h1>\n</main>',
            },
            {
              id: randomUUID(),
              type: "callout",
              tone: "tip",
              title: "Accessibility check",
              text: "Keep heading levels sequential (h1, then h2, then h3) so keyboard and screen-reader users can jump across sections effortlessly.",
            },
          ],
        },
        {
          id: randomUUID(),
          title: "Style a simple page",
          kind: "practice",
          required: true,
          assessment: {
            instructions: "Check your understanding of semantic HTML landmarks and CSS basics.",
            questions: [
              {
                id: randomUUID(),
                type: "multiple_choice",
                prompt: "Which HTML element should wrap the primary unique content of a page?",
                points: 2,
                options: [
                  { id: optSemantic, text: "<main>" },
                  { id: optDiv, text: "<div>" },
                  { id: optSpan, text: "<span>" },
                ],
                correctOptionIds: [optSemantic],
                hint: "Think about the landmark element screen readers use to skip repeated headers.",
                explanation: "<main> identifies the dominant content of the document body.",
              },
              {
                id: randomUUID(),
                type: "multiple_select",
                prompt: "Which attributes can provide an accessible name?",
                points: 3,
                options: [
                  { id: optAriaLabel, text: "aria-label" },
                  { id: optAriaLabelledBy, text: "aria-labelledby" },
                  { id: optDataColor, text: "data-color" },
                ],
                correctOptionIds: [optAriaLabel, optAriaLabelledBy],
                explanation:
                  "aria-label supplies text directly. aria-labelledby refers to text in another element.",
              },
            ],
          },
        },
        {
          id: randomUUID(),
          title: "Double the input",
          kind: "coding",
          required: false,
          coding: {
            statement: "Read an integer from standard input and print twice its value.",
            constraints: "The input is an integer between -1000 and 1000.",
            starter: "const value = Number(stdin.trim());\n// Print the doubled value.\n",
            xp: 10,
            hint: "Multiply the input by two before printing it.",
            hintXpCost: 2,
            samples: [{ input: "5", output: "10" }],
            hidden: [
              { input: "-173", output: "-346" },
              { input: "47", output: "94" },
            ],
          },
        },
        {
          id: randomUUID(),
          title: "Sum two numbers",
          kind: "coding",
          required: false,
          coding: {
            statement: "Read two space-separated integers from standard input and print their sum.",
            constraints: "Each integer is between -10000 and 10000.",
            starter: "const [a, b] = stdin.trim().split(/\\s+/).map(Number);\n// Print a + b.\n",
            xp: 15,
            hint: "Add the two parsed numbers and pass the sum to print().",
            hintXpCost: 3,
            samples: [{ input: "4 9", output: "13" }],
            hidden: [
              { input: "-12 20", output: "8" },
              { input: "105 245", output: "350" },
            ],
          },
        },
      ),
      level("Make pages interactive", {
        id: randomUUID(),
        title: "Handle a button click",
        kind: "practice",
        required: true,
      }),
    ],
  },
  {
    id: randomUUID(),
    title: "Full stack applications",
    levels: [
      level("Connect a server", {
        id: randomUUID(),
        title: "Trace a request and response",
        kind: "lesson",
        required: true,
      }),
      level("Ship a small application", {
        id: randomUUID(),
        title: "Submit a feature walkthrough",
        kind: "assignment",
        required: true,
      }),
    ],
  },
];

check(
  await client
    .from("course_drafts")
    .upsert(
      { course_id: courseId, working_title: title, outline },
      { onConflict: "course_id", ignoreDuplicates: true },
    ),
  "Seed course draft",
);
check(
  await client
    .from("course_drafts")
    .update({ outline })
    .eq("course_id", courseId)
    .is("outline", null),
  "Populate the pre-existing fixture outline",
);
check(
  await client
    .from("instructor_assignments")
    .upsert(
      { course_id: courseId, instructor_id: assignedInstructor },
      { onConflict: "instructor_id,course_id", ignoreDuplicates: true },
    ),
  "Assign Instructor A",
);
console.log(`Course ready at /courses/${courseSlug}. Fixture password: ${password}`);
