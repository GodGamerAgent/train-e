import { getQuickJS } from "quickjs-emscripten";

const { code, cases, mode } = JSON.parse(
  await Array.fromAsync(process.stdin).then((parts) => Buffer.concat(parts).toString("utf8")),
);
const engine = await getQuickJS();
const maxOutput = 8_000;

function execute(test) {
  const runtime = engine.newRuntime();
  runtime.setMemoryLimit(16 * 1024 * 1024);
  runtime.setMaxStackSize(256 * 1024);
  const started = performance.now();
  const deadline = started + 250;
  let timedOut = false;
  let overflow = false;
  runtime.setInterruptHandler(() => {
    timedOut = performance.now() >= deadline;
    return timedOut || overflow;
  });
  const vm = runtime.newContext();
  let output = "";
  try {
    const input = vm.newString(test.input);
    vm.setProp(vm.global, "stdin", input);
    input.dispose();
    const print = vm.newFunction("print", (...args) => {
      const line = args.map((arg) => vm.getString(arg)).join(" ");
      if (output.length + line.length + 1 > maxOutput) {
        overflow = true;
        return { error: vm.newError("Output limit exceeded") };
      }
      output += `${line}\n`;
      return vm.undefined;
    });
    vm.setProp(vm.global, "print", print);
    const consoleObject = vm.newObject();
    vm.setProp(consoleObject, "log", print);
    vm.setProp(vm.global, "console", consoleObject);
    consoleObject.dispose();
    print.dispose();
    const evaluated = vm.evalCode(code, "submission.js", { type: "global" });
    if (evaluated.error) {
      let error;
      if (mode === "run") {
        const message = vm.getProp(evaluated.error, "message");
        error = vm.getString(message).slice(0, 2000);
        message.dispose();
      }
      evaluated.error.dispose();
      return {
        verdict: timedOut ? "time_limit" : "runtime_error",
        output,
        error,
        timeMs: Math.round(performance.now() - started),
      };
    }
    evaluated.value.dispose();
    if (overflow) return { verdict: "runtime_error" };
    return {
      timeMs: Math.round(performance.now() - started),
      verdict:
        mode === "run" ||
        output.replace(/\r\n/g, "\n").trimEnd() === test.output.replace(/\r\n/g, "\n").trimEnd()
          ? "accepted"
          : "wrong_answer",
      output,
    };
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

const results = [];
let verdict = "accepted";
for (const test of cases) {
  const result = execute(test);
  if (mode !== "submit") results.push(result);
  if (result.verdict !== "accepted") {
    if (verdict === "accepted") verdict = result.verdict;
    if (mode === "submit") break;
  }
}
process.stdout.write(JSON.stringify({ verdict, sampleResults: results }));
