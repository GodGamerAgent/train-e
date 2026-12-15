import type { DebugStep } from "../types/workbench";

export function pythonTrace(source: string) {
  const encoded = Buffer.from(source, "utf8").toString("base64");
  return `import base64 as _b64
import json as _json
import sys as _sys
_source = _b64.b64decode("${encoded}").decode("utf-8")
_steps = []
_console = ""
_bytes_left = 405000
_truncated = False
_failure = ""
_real_stdout = _sys.stdout

class _Stdout:
    encoding = "utf-8"
    def write(self, value):
        global _console
        _console = (_console + value)[-2500:]
        return len(value)
    def flush(self):
        pass

def _value(value):
    kind = type(value)
    if kind in (str, int, float, bool, type(None)):
        try:
            return repr(value[:120] if kind is str else value)[:140]
        except Exception:
            return "<value>"
    if kind in (list, tuple):
        return "[" + ", ".join(
            _value(item) if type(item) in (str, int, float, bool, type(None)) else "…"
            for item in value[:6])[:135] + (", …]" if len(value) > 6 else "]")
    if kind in (dict, set):
        return "<" + kind.__name__ + " with " + str(len(value)) + " items>"
    return "<" + kind.__name__ + ">"

def _trace(frame, event, arg):
    global _bytes_left, _truncated
    if frame.f_code.co_filename != "student.py":
        return None
    if event not in ("line", "return"):
        return _trace
    if len(_steps) >= 2000 or _bytes_left <= 0:
        _truncated = True
        return None
    values = {}
    for name, value in frame.f_locals.items():
        if not name.startswith("__"):
            values[name[:80]] = _value(value)
            if len(values) >= 20:
                break
    current = frame
    stack = []
    while current is not None and len(stack) < 14:
        if current.f_code.co_filename == "student.py":
            stack.append({"name": current.f_code.co_name[:120], "line": current.f_lineno})
        current = current.f_back
    item = {"line": frame.f_lineno, "locals": values, "stack": stack, "stdout": _console}
    size = len(_json.dumps(item, ensure_ascii=True))
    if size > _bytes_left:
        _bytes_left = 0
        _truncated = True
        return None
    _bytes_left -= size
    _steps.append(item)
    return _trace

try:
    _sys.stdout = _Stdout()
    _sys.settrace(_trace)
    exec(compile(_source, "student.py", "exec"), {"__name__": "__main__"})
except BaseException as error:
    _failure = type(error).__name__
    if isinstance(error, SyntaxError):
        _failure += " · line " + str(error.lineno or 1)
finally:
    _sys.settrace(None)
    _real_stdout.write(_json.dumps({"steps": _steps, "stdout": _console, "failure": _failure, "truncated": _truncated}, ensure_ascii=True))
`;
}

export function readPythonTrace(output: string): {
  steps: DebugStep[];
  stdout: string;
  failure: string;
  truncated: boolean;
} {
  const payload: {
    steps?: unknown[];
    stdout?: unknown;
    failure?: unknown;
    truncated?: unknown;
  } = JSON.parse(output);
  if (!Array.isArray(payload.steps) || payload.steps.length > 2000)
    throw new Error("Invalid trace.");
  const steps = payload.steps.filter((step): step is DebugStep => {
    if (!step || typeof step !== "object") return false;
    const item = step as DebugStep;
    return (
      Number.isInteger(item.line) &&
      item.line > 0 &&
      item.line <= 12_001 &&
      typeof item.stdout === "string" &&
      item.stdout.length <= 5000 &&
      item.locals &&
      typeof item.locals === "object" &&
      !Array.isArray(item.locals) &&
      Object.keys(item.locals).length <= 20 &&
      Object.values(item.locals).every(
        (value) => typeof value === "string" && value.length <= 150,
      ) &&
      Array.isArray(item.stack) &&
      item.stack.length <= 14 &&
      item.stack.every(
        (frame) => frame && typeof frame.name === "string" && Number.isInteger(frame.line),
      )
    );
  });
  if (steps.length !== payload.steps.length) throw new Error("Invalid trace steps.");
  return {
    steps,
    stdout: typeof payload.stdout === "string" ? payload.stdout.slice(0, 5000) : "",
    failure: typeof payload.failure === "string" ? payload.failure.slice(0, 100) : "",
    truncated: payload.truncated === true,
  };
}
