import "server-only";
import type { Language } from "../types/workbench";
import { pythonTrace, readPythonTrace } from "./python";

export const tracers: Partial<
  Record<
    Language,
    {
      instrument: typeof pythonTrace;
      read: typeof readPythonTrace;
    }
  >
> = { python: { instrument: pythonTrace, read: readPythonTrace } };
