import { defineConfig } from "@playwright/test";
import auth from "./playwright.auth.config";

export default defineConfig({
  ...auth,
  webServer: [
    ...[auth.webServer].flat().filter((server) => server !== undefined),
    {
      command: "npm run lesson:frame",
      url: "http://127.0.0.1:3001/health",
      reuseExistingServer: !process.env.CI,
    },
  ],
  testMatch: ["**/portal-access.spec.ts", "**/lesson-builder.spec.ts", "**/xp-ledger.spec.ts", "**/pilot.spec.ts"],
});
