import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:5175";

export default defineConfig({
  testDir: "tests",
  testMatch: "*.e2e.ts",
  outputDir: "node_modules/.cache/playwright-results",
  use: { baseURL, trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5175 --strictPort",
    url: `${baseURL}/playground/`,
  },
});
