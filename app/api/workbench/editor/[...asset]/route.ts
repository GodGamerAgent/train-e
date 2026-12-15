import { readFile } from "node:fs/promises";
import { join } from "node:path";

const types: Record<string, string> = {
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  ttf: "font/ttf",
  woff2: "font/woff2",
  svg: "image/svg+xml",
};

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/workbench/editor/[...asset]">,
) {
  const { asset } = await params;
  const extension = asset.at(-1)?.split(".").at(-1);
  if (
    asset[0] !== "vs" ||
    !extension ||
    !Object.hasOwn(types, extension) ||
    asset.some((part) => !/^[\w][\w.-]*$/.test(part))
  )
    return new Response(null, { status: 404 });
  try {
    const file = await readFile(join(process.cwd(), "node_modules/monaco-editor/min", ...asset));
    return new Response(file, {
      headers: {
        "Content-Type": types[extension],
        "Cache-Control": "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
