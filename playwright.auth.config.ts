import { defineConfig } from "@playwright/test";
import common from "./playwright.config";

const origin = "http://localhost:3000";

export default defineConfig({
  ...common,
  testIgnore: undefined,
  testMatch: "**/authentication.spec.ts",
  use: { ...common.use, baseURL: origin },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3000",
    url: `${origin}/sign-in`,
    reuseExistingServer: !process.env.CI,
  },
});
