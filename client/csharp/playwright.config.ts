import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:5174";

export default defineConfig({
  testDir: "tests",
  // Not *.test.ts or *.spec.ts, those belong to Vitest.
  testMatch: "*.e2e.ts",
  outputDir: "test-results",
  fullyParallel: true,
  expect: { timeout: 10_000 },
  use: { baseURL, trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev:csharp",
    cwd: "..",
    url: `${baseURL}/playground/csharp/`,
    reuseExistingServer: true,
  },
});
