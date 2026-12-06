import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

function loadEnvFile(relPath: string): Record<string, string> {
  const filePath = path.join(root, relPath);
  if (!fs.existsSync(filePath)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index <= 0) continue;
    out[trimmed.slice(0, index)] = trimmed.slice(index + 1);
  }
  return out;
}

const baseURL = "http://127.0.0.1:3100";
const testEnv = {
  ...loadEnvFile(".env.test"),
  ...loadEnvFile(".env.local"),
  ...loadEnvFile(".env"),
};

/** Production server: the service worker is intentionally disabled in dev. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  globalSetup: "./tests/e2e/global-setup.ts",
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "phase6-pwa",
      testMatch: /phase6-pwa-.*\.spec\.ts/,
    },
  ],
  webServer: {
    command: "pnpm exec next start -p 3100 -H 127.0.0.1",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      ...testEnv,
    },
  },
});
