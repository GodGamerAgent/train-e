import { expect, test } from "@playwright/test";
import {
  type AssessmentContent,
  createQuestion,
  gradeAssessmentLocally,
  type LessonBlock,
  parseAssessment,
  parseLessonBlocks,
  parseLessonSource,
  serializeLessonSource,
  stripAnswerKeys,
} from "../lib/courses/content";
import { isSafeUrl, parseSafeHtml } from "../lib/courses/html-sanitize";
import { parseMarkdown } from "../lib/courses/markdown";

test("interactive lesson files survive the raw lesson round trip", () => {
  const block: LessonBlock = {
    id: crypto.randomUUID(), type: "interactive",
    files: { html: "<button>Try me</button>", css: "button { color: blue; }", js: 'console.log("ready");' },
  };
  const source = serializeLessonSource([block]);
  expect(parseLessonSource(source, [block])).toEqual([block]);
  expect(parseLessonBlocks([block])).toEqual([block]);
  expect(parseLessonBlocks([{ ...block, files: { ...block.files, js: 42 } }])).toBeUndefined();
});

test("blanks and matching keep their answer keys private and grade every part in preview", () => {
  const blank = createQuestion("fill_in_the_blanks");
  const match = createQuestion("matching");
  const assessment = parseAssessment({ questions: [
    { ...blank, blankAnswers: [["private accepted answer", "alternative"], ["two"]] },
    { ...match, matchPairs: match.matchPairs?.map((pair, index) => ({
      ...pair, left: `Item ${index + 1}`, right: index === 0 ? "Zebra" : "Ant",
    })) },
  ] });
  if (!assessment || !match.matchPairs) throw new Error("Question pattern fixture is invalid.");
  const student = stripAnswerKeys(assessment);
  expect(JSON.stringify(student)).not.toContain("private accepted answer");
  expect(JSON.stringify(student)).not.toContain("matchPairs");
  expect(student?.questions[0].blankCount).toBe(2);
  expect(student?.questions[1].matchChoices?.map((choice) => choice.text)).toEqual(["Ant", "Zebra"]);

  const grade = gradeAssessmentLocally(assessment, {
    [blank.id]: ["  ALTERNATIVE ", "two"],
    [match.id]: [match.matchPairs[1].rightId, match.matchPairs[0].rightId],
  });
  expect(grade.autoEarnedPoints).toBe(1);
  expect(grade.results.map(({ status }) => status)).toEqual(["correct", "incorrect"]);
  expect(grade.results[1].partFeedback).toEqual([
    { correct: false, expected: "Zebra" },
    { correct: false, expected: "Ant" },
  ]);
  expect(gradeAssessmentLocally(assessment, { [blank.id]: ["alternative", " "] }).results[0].status).toBe("unanswered");
});

test.describe("HTML allowlist sanitizer and Markdown/Raw source preservation", () => {
  test("strips dangerous HTML tags, event handlers, and javascript URLs while keeping safe tags", () => {
    const raw = `
      <aside data-callout="tip" onclick="alert(1)">
        <strong>Safe bold</strong> and <a href="https://example.org" target="_blank">Safe link</a>
        <a href="javascript:alert(2)">Bad link</a>
        <img src="/full-stack-course.webp" alt="Course diagram" onerror="alert(3)" />
        <script>window.__pwned = true;</script>
        <iframe src="https://evil.example"></iframe>
      </aside>
    `;
    const result = parseSafeHtml(raw);
    expect(result.strippedTags).toContain("script");
    expect(result.strippedTags).toContain("iframe");
    expect(result.strippedAttributes).toContain("aside[onclick]");
    expect(result.strippedAttributes).toContain("a[href]");
    expect(result.strippedAttributes).toContain("img[onerror]");

    const serialized = JSON.stringify(result.nodes);
    expect(serialized).not.toContain("__pwned");
    expect(serialized).not.toContain("javascript:");
    expect(serialized).not.toContain("onerror");
    expect(serialized).not.toContain("onclick");
    expect(serialized).toContain("Safe bold");
    expect(serialized).toContain("noopener noreferrer");
    expect(serialized).toContain("/full-stack-course.webp");
  });

  test("validates safe link and image URLs strictly", () => {
    expect(isSafeUrl("https://developer.mozilla.org/en-US/", "link")).toBe(true);
    expect(isSafeUrl("mailto:team@example.org", "link")).toBe(true);
    expect(isSafeUrl("/full-stack-course.webp", "image")).toBe(true);
    expect(isSafeUrl("javascript:alert(1)", "link")).toBe(false);
    expect(isSafeUrl("  java\tscript:alert(1)", "link")).toBe(false);
    expect(isSafeUrl("data:text/html,<script>alert(1)</script>", "image")).toBe(false);
    expect(isSafeUrl("//evil.example/img.png", "image")).toBe(false);
  });

  test("preserves hand-written Markdown and HTML blocks verbatim across Visual and Raw switches", () => {
    const handWrittenHtml = `<details open>\n  <summary>Inspect DOM</summary>\n  <p>Use <code>&lt;main&gt;</code> for primary content.</p>\n</details>`;
    const handWrittenMd = `Use **bold** emphasis, \`inline code\`, and [MDN docs](https://developer.mozilla.org).`;
    const combined = `## Visual heading\n\nPlain intro paragraph.\n\n${handWrittenHtml}\n\n${handWrittenMd}\n\n---`;

    const parsed = parseLessonSource(combined);
    expect(parsed.map((block) => block.type)).toEqual([
      "heading",
      "text",
      "html",
      "markdown",
      "divider",
    ]);
    expect(parsed[2]).toMatchObject({ type: "html", source: handWrittenHtml });
    expect(parsed[3]).toMatchObject({ type: "markdown", source: handWrittenMd });

    const withVisual: LessonBlock[] = [
      ...parsed,
      { id: crypto.randomUUID(), type: "callout", tone: "info", title: "Note", text: "Keep going" },
    ];
    const reserialized = serializeLessonSource(withVisual);
    expect(reserialized).toContain(handWrittenHtml);
    expect(reserialized).toContain(handWrittenMd);
    expect(reserialized).toContain("> [!INFO] Note");
  });

  test("parses Markdown tables, callouts, lists, and code blocks cleanly", () => {
    const md = `## Overview\n\n> [!WARNING] Watch out\n> Keep secrets server-side.\n\n| Tag | Role |\n| --- | --- |\n| \`<nav>\` | Navigation |\n\n\`\`\`js\nconst ok = true;\n\`\`\``;
    const parsed = parseMarkdown(md);
    expect(parsed.blocks.map((b) => b.type)).toEqual(["heading", "callout", "table", "code"]);
  });

  test("strips answer keys for students and grades all four question types accurately", () => {
    const optA = crypto.randomUUID();
    const optB = crypto.randomUUID();
    const optC = crypto.randomUUID();
    const qMc = crypto.randomUUID();
    const qMs = crypto.randomUUID();
    const qSa = crypto.randomUUID();
    const qWr = crypto.randomUUID();

    const assessment: AssessmentContent = {
      instructions: "Complete all four questions.",
      questions: [
        {
          id: qMc,
          type: "multiple_choice",
          prompt: "Single choice",
          points: 2,
          options: [
            { id: optA, text: "Right" },
            { id: optB, text: "Wrong" },
          ],
          correctOptionIds: [optA],
          hint: "Pick the first one",
          explanation: "Option A is right.",
        },
        {
          id: qMs,
          type: "multiple_select",
          prompt: "Multi select",
          points: 3,
          options: [
            { id: optA, text: "One" },
            { id: optB, text: "Two" },
            { id: optC, text: "Three" },
          ],
          correctOptionIds: [optA, optC],
          explanation: "One and Three match.",
        },
        {
          id: qSa,
          type: "short_answer",
          prompt: "HTTP status for Not Found",
          points: 2,
          acceptedAnswers: ["404", "Not Found"],
          explanation: "404 indicates not found.",
        },
        {
          id: qWr,
          type: "written_response",
          prompt: "Explain why RLS matters",
          points: 5,
          rubric: "SECRET_RUBRIC_PHRASE_DO_NOT_LEAK",
          explanation: "RLS enforces row permissions inside PostgreSQL.",
        },
      ],
    };

    const studentSafe = stripAnswerKeys(assessment);
    const dumped = JSON.stringify(studentSafe);
    expect(dumped).not.toContain("correctOptionIds");
    expect(dumped).not.toContain("acceptedAnswers");
    expect(dumped).not.toContain("SECRET_RUBRIC_PHRASE_DO_NOT_LEAK");
    expect(dumped).not.toContain("Option A is right.");
    expect(dumped).not.toContain("Pick the first one");
    expect(studentSafe?.questions[0]).toMatchObject({ hasHint: true, hintXpCost: 1 });

    const graded = gradeAssessmentLocally(assessment, {
      [qMc]: optA,
      [qMs]: [optC, optA],
      [qSa]: "  not found ",
      [qWr]: "It protects direct API access even if UI checks fail.",
    });
    expect(graded.autoEarnedPoints).toBe(7);
    expect(graded.autoPossiblePoints).toBe(7);
    expect(graded.totalPossiblePoints).toBe(12);
    expect(graded.hasWrittenResponse).toBe(true);
    expect(graded.results.map((r) => r.status)).toEqual([
      "correct",
      "correct",
      "correct",
      "submitted",
    ]);

    const wrongMulti = gradeAssessmentLocally(assessment, {
      [qMc]: optB,
      [qMs]: [optA, optB, optC],
      [qSa]: "200",
      [qWr]: "",
    });
    expect(wrongMulti.autoEarnedPoints).toBe(0);
    expect(wrongMulti.results.map((r) => r.status)).toEqual([
      "incorrect",
      "incorrect",
      "incorrect",
      "unanswered",
    ]);
  });
});
