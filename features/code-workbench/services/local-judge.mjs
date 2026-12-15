import { execFile } from "node:child_process";
import { join } from "node:path";

export function interpret({ mode, code, cases }) {
  const root = process.cwd();
  const entry = join(root, "scripts/judge-runtime.mjs");
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [
        "--permission",
        `--allow-fs-read=${join(root, "node_modules")}`,
        `--allow-fs-read=${entry}`,
        entry,
      ],
      { env: {}, cwd: root, timeout: 8_000, killSignal: "SIGKILL", maxBuffer: 512_000 },
      (error, stdout) => {
        const unavailable = {
          verdict: error?.killed ? "time_limit" : "judge_unavailable",
          sampleResults: [],
        };
        if (error) return resolve(unavailable);
        try {
          resolve(JSON.parse(stdout));
        } catch {
          resolve(unavailable);
        }
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ mode, code, cases }));
  });
}
