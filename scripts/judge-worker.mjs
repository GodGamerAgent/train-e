import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { gradeCode, queueStatus } from "../features/code-workbench/services/judge.mjs";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key)
  throw new Error("Configure server-side Supabase credentials before starting the judge.");
const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

console.log("Train-e coding judge is polling for queued jobs.");
for (;;) {
  const { error: deadlineError } = await db.rpc("submit_due_evaluation");
  if (deadlineError) console.error("Could not check test deadlines:", deadlineError.message);
  const { data: job, error } = await db.rpc("claim_coding_job");
  if (error) console.error("Could not claim a coding job:", error.message);
  if (!job) {
    if (process.argv.includes("--once")) break;
    await delay(500);
    continue;
  }
  let verdict = "judge_unavailable";
  let result = null;
  try {
    if (Array.isArray(job.cases) && job.cases.length) {
      result = await gradeCode(
        { sourceCode: job.code, driverCode: job.driverCode, languageId: job.languageId, stdin: "", timeMs: 1000, memoryMb: 64 },
        job.cases,
      );
      verdict = queueStatus[result.status];
    }
  } catch {
    // Persist an unavailable verdict without returning provider details or hidden inputs.
  }
  const finished = await db.rpc("finish_workbench_job", {
    p_id: job.id,
    p_lease: job.lease,
    p_verdict: verdict,
    p_result: result,
    p_sample_results:
      job.mode === "samples"
        ? (result?.cases.map((item) => ({
            verdict: queueStatus[item.status],
            output: item.actual,
          })) ?? [])
        : [],
  });
  if (finished.error) console.error("Could not finalize a coding job:", finished.error.message);
  if (process.argv.includes("--once")) break;
}
