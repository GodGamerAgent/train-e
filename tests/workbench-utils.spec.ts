import { expect, test } from "@playwright/test";
import { nextBreakpoint } from "../features/code-workbench/debugger/replay";
import { readPythonTrace } from "../features/code-workbench/debugger/python";
import { executeJudge0, submitJudge0 } from "../features/code-workbench/services/judge0.mjs";
import { parseProblem } from "../features/code-workbench/types/validation";

test("Judge0 adapters exchange UTF-8 and redact hidden batch cases", async () => {
  const saved = {
    fetch: globalThis.fetch,
    url: process.env.JUDGE0_API_URL,
    key: process.env.JUDGE0_API_KEY,
  };
  process.env.JUDGE0_API_URL = "https://judge.invalid";
  process.env.JUDGE0_API_KEY = "test-token";
  const requests: { url: string; init?: RequestInit }[] = [];
  const encode = (s: string) => Buffer.from(s).toString("base64");
  const row = { status: { id: 3 }, stdout: encode("café 🍵"), time: "0.028", memory: 2300 };
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.includes("wait=true")) return Response.json(row);
    if (init?.method === "POST") return Response.json([{ token: "visible" }, { token: "secret" }]);
    return Response.json({
      submissions: [
        { ...row, token: "secret", stdout: encode("PRIVATE"), status: { id: 4 } },
        { ...row, token: "visible" },
      ],
    });
  };
  try {
    const input = {
      source: 'print("café")',
      stdin: "🍵",
      languageId: 71,
      timeMs: 1000,
      memoryMb: 64,
    };
    const execution = await executeJudge0(input);
    expect(execution).toMatchObject({ stdout: "café 🍵", timeMs: 28, memoryKb: 2300 });
    const request = JSON.parse(String(requests[0].init?.body));
    expect(request).toMatchObject({
      source_code: encode(input.source),
      stdin: encode(input.stdin),
      enable_network: false,
    });
    expect(new Headers(requests[0].init?.headers).get("X-Auth-Token")).toBe("test-token");
    const result = await submitJudge0(input, [
      { input: "a", expectedOutput: "café 🍵", isHidden: false },
      { input: "PRIVATE", expectedOutput: "PRIVATE", isHidden: true },
    ]);
    expect(result).toMatchObject({ status: "Wrong answer", passed: 1, total: 2 });
    expect(result.cases[1]).toEqual({
      index: 1,
      status: "Wrong answer",
      hidden: true,
      timeMs: 28,
      memoryKb: 2300,
    });
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.url === undefined) delete process.env.JUDGE0_API_URL;
    else process.env.JUDGE0_API_URL = saved.url;
    if (saved.key === undefined) delete process.env.JUDGE0_API_KEY;
    else process.env.JUDGE0_API_KEY = saved.key;
  }
});

test("trace replay continues to the next matching line", () => {
  const step = (line: number) => ({
    line,
    locals: { count: "1" },
    stack: [{ name: "solve", line }],
    stdout: "",
  });
  const buffer = JSON.stringify({
    steps: [step(1), step(7), step(5)],
    stdout: "done",
    truncated: false,
  });
  const { steps } = readPythonTrace(buffer);
  expect(nextBreakpoint(steps, 0, [7])).toBe(1);
  expect(nextBreakpoint(steps, 1, [7])).toBe(2);
  expect(() => readPythonTrace(JSON.stringify({ steps: [step(-1)] }))).toThrow("Invalid trace");
});

test("workbench configuration validates visibility and execution bounds", () => {
  const value = {
    title: "Unicode echo",
    slug: "unicode-echo",
    difficulty: "Easy",
    tags: ["strings"],
    statement: "Echo the input.",
    constraints: "",
    timeMs: 1000,
    memoryMb: 64,
    templates: { python: { starterCode: "print(input())" } },
    cases: [
      { input: "é", expectedOutput: "é", isHidden: false },
      { input: "hidden", expectedOutput: "hidden", isHidden: true },
    ],
  };
  expect(parseProblem(value)).toMatchObject(value);
  expect(parseProblem({ ...value, memoryMb: 1024 })).toBeNull();
  expect(parseProblem({ ...value, cases: value.cases.slice(0, 1) })).toBeNull();
});
