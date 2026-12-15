import { setTimeout as delay } from "node:timers/promises";

const fields = "status,stdout,stderr,compile_output,time,memory,exit_code";
const encode = (value) => Buffer.from(value, "utf8").toString("base64");
const decode = (value, limit = 16_000) =>
  typeof value === "string" ? Buffer.from(value, "base64").toString("utf8").slice(0, limit) : "";

export function verdict(status) {
  if (status === 3) return "Accepted";
  if (status === 4) return "Wrong answer";
  if (status === 5) return "Time limit exceeded";
  if (status === 6) return "Compilation error";
  if (status >= 7 && status <= 12) return "Runtime error";
  return "Judge unavailable";
}

export function normalize(row, outputLimit) {
  return {
    status: verdict(row.status?.id),
    stdout: decode(row.stdout, outputLimit),
    stderr: decode(row.stderr),
    compileOutput: decode(row.compile_output),
    timeMs:
      row.time == null || !Number.isFinite(Number(row.time))
        ? null
        : Math.round(Number(row.time) * 1000),
    memoryKb: typeof row.memory === "number" ? row.memory : null,
    exitCode: typeof row.exit_code === "number" ? row.exit_code : null,
  };
}

export function judgeConfigured() {
  return Boolean(process.env.JUDGE0_API_URL);
}

function client(signal) {
  const base = new URL(process.env.JUDGE0_API_URL);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error("Invalid Judge0 endpoint.");
  const header = process.env.JUDGE0_API_KEY_HEADER || "X-Auth-Token";
  const key = process.env.JUDGE0_API_KEY;
  return async (path, body) => {
    const response = await fetch(`${base.href.replace(/\/$/, "")}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(key ? { [header]: key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      signal,
    });
    if (!response.ok) {
      const error = new Error("Judge0 request failed.");
      error.status = response.status;
      throw error;
    }
    return response.json();
  };
}

function payload({ languageId, source, stdin, timeMs, memoryMb, expectedOutput, outputLimit }) {
  return {
    language_id: languageId,
    source_code: encode(source),
    stdin: encode(stdin),
    ...(expectedOutput === undefined ? {} : { expected_output: encode(expectedOutput) }),
    cpu_time_limit: timeMs / 1000,
    wall_time_limit: Math.max(2, timeMs / 1000 + 2),
    memory_limit: memoryMb * 1024,
    max_file_size: outputLimit ? 512 : 128,
    enable_network: false,
  };
}

function tokenOf(row) {
  if (typeof row?.token !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.token))
    throw new Error("Judge0 did not return a submission token.");
  return row.token;
}

async function poll(get, signal) {
  for (;;) {
    const rows = await get();
    if (rows.length && rows.every((row) => row && Number(row.status?.id) > 2)) return rows;
    await delay(350, undefined, { signal });
  }
}

export async function executeJudge0(input) {
  const signal = AbortSignal.timeout(22_000);
  const request = client(signal);
  let row;
  try {
    row = await request(
      `/submissions?base64_encoded=true&wait=true&fields=${fields},token`,
      payload(input),
    );
  } catch (error) {
    if (error.status !== 400 && error.status !== 422) throw error;
    row = await request("/submissions?base64_encoded=true&wait=false", payload(input));
  }
  if (!(Number(row?.status?.id) > 2)) {
    const token = tokenOf(row);
    [row] = await poll(
      async () => [await request(`/submissions/${token}?base64_encoded=true&fields=${fields}`)],
      signal,
    );
  }
  return normalize(row, input.outputLimit);
}

export async function submitJudge0(input, cases) {
  const signal = AbortSignal.timeout(23_000);
  const request = client(signal);
  const queued = await request("/submissions/batch?base64_encoded=true", {
    submissions: cases.map((test) =>
      payload({ ...input, stdin: test.input, expectedOutput: test.expectedOutput }),
    ),
  });
  if (!Array.isArray(queued) || queued.length !== cases.length)
    throw new Error("Incomplete Judge0 batch.");
  const tokens = queued.map(tokenOf);
  const rows = await poll(async () => {
    const response = await request(
      `/submissions/batch?tokens=${tokens.join(",")}&base64_encoded=true&fields=${fields},token`,
    );
    const byToken = new Map((response.submissions ?? []).map((row) => [row?.token, row]));
    return tokens.map((token) => byToken.get(token));
  }, signal);
  return summarize(
    rows.map((row) => normalize(row)),
    cases,
  );
}

export function summarize(executions, cases) {
  const max = (key) => {
    const values = executions.map((item) => item[key]).filter((value) => value !== null);
    return values.length ? Math.max(...values) : null;
  };
  return {
    status: executions.find((item) => item.status !== "Accepted")?.status ?? "Accepted",
    passed: executions.filter((item) => item.status === "Accepted").length,
    total: cases.length,
    timeMs: max("timeMs"),
    memoryKb: max("memoryKb"),
    cases: cases.map(({ input, expectedOutput, isHidden }, index) => {
      const { status, timeMs, memoryKb, stdout } = executions[index];
      return {
        index,
        status,
        hidden: isHidden,
        timeMs,
        memoryKb,
        ...(!isHidden ? { input, expected: expectedOutput, actual: stdout } : {}),
      };
    }),
  };
}

export function mergeSource(sourceCode, driverCode, languageId) {
  let source = sourceCode;
  if (driverCode) {
    const marker = "{{CODE}}";
    if (driverCode.includes(marker)) source = driverCode.replace(marker, () => sourceCode);
    else source = `${sourceCode}\n${driverCode}`;
  }
  // Keep Train-e's published JavaScript starter-code contract on Node.
  if (languageId === 63)
    source = `globalThis.stdin = require("fs").readFileSync(0, "utf8"); globalThis.print = console.log.bind(console);\n${source}`;
  return source;
}
