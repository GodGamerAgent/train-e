import { runCode } from "@/features/code-workbench/services/judge.mjs";
import { prepare, responseError, WorkbenchError } from "@/features/code-workbench/services/request";

export async function POST(request: Request) {
  try {
    const { input, body, context, problem } = await prepare(request, false, true);
    const driver = body.driverCode;
    if (driver !== undefined && (typeof driver !== "string" || driver.length > 12_000))
      throw new WorkbenchError("Invalid optional driver.", 400);
    const execution = await runCode({
      ...input,
      driverCode: "driverCode" in input && (context || problem) ? input.driverCode : driver,
    });
    return Response.json(execution);
  } catch (error) {
    return responseError(error);
  }
}
