import { defineConfig } from "@playwright/test";

const previewOrigin = "http://localhost:3000";

export default defineConfig({
  testDir: "./tests",
  testIgnore: ["**/authentication.spec.ts", "**/portal-access.spec.ts", "**/lesson-builder.spec.ts", "**/xp-ledger.spec.ts", "**/pilot.spec.ts"],
  use: { baseURL: previewOrigin, browserName: "chromium" },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3000",
    url: `${previewOrigin}/dev/components`,
    reuseExistingServer: !process.env.CI,
  },
});
