import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  outputFileTracingIncludes: {
    "/api/workbench/{run,submit}": ["./scripts/judge-runtime.mjs", "./node_modules/quickjs-emscripten/**/*", "./node_modules/@jitl/**/*"],
    "/api/workbench/editor/**": ["./node_modules/monaco-editor/min/**/*"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
