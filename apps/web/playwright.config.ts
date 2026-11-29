import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";
import path from "node:path";
import { e2eGoogleOrigin } from "./e2e/helpers/google";
import { e2eSandboxToken, e2eSandboxUrl } from "./e2e/helpers/sandbox";
import { promptedOrigins } from "./e2e/helpers/storage";

dotenv.config({ path: path.resolve(__dirname, ".env.local") });

const isCI = !!process.env.CI;
const port = process.env.E2E_PORT ?? "4717";
const baseURL = `http://localhost:${port}`;
const redisUrl = process.env.REDIS_URL?.trim();

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: 1,
  reporter: isCI ? [["line"], ["html", { open: "never" }]] : "line",
  use: {
    baseURL,
    // Specs find elements by their English text, whatever the machine's language.
    locale: "en-US",
    // The one-time two-factor prompt would cover pages in unrelated tests.
    storageState: { cookies: [], origins: promptedOrigins() },
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Run the standalone server so CI exercises the same artifact the Docker image ships.
    // Static assets aren't bundled into the standalone tree, so copy them in first.
    command: isCI
      ? "mkdir -p .next/standalone/apps/web/.next .next/standalone/apps/web/public && cp -r .next/static .next/standalone/apps/web/.next/static && cp -r public/. .next/standalone/apps/web/public && node .next/standalone/apps/web/server.js"
      : "npm run build && mkdir -p .next/standalone/apps/web/.next .next/standalone/apps/web/public && cp -r .next/static .next/standalone/apps/web/.next/static && cp -r public/. .next/standalone/apps/web/public && node .next/standalone/apps/web/server.js",
    url: baseURL,
    reuseExistingServer: !isCI,
    timeout: 180 * 1000,
    env: {
      // The standalone server binds to HOSTNAME, which Docker sets to the
      // container ID. Listen everywhere, as the app image does.
      HOSTNAME: "0.0.0.0",
      PORT: port,
      DATABASE_URL: path.resolve(__dirname, "data/test.db"),
      MIGRATIONS_FOLDER: path.resolve(__dirname, "drizzle"),
      BETTER_AUTH_SECRET: "testsecret1234567890123456789012",
      BETTER_AUTH_URL: baseURL,
      // An address a connector on another computer could dial; the loopback
      // one above only serves a connector on this computer.
      EXTRA_TRUSTED_ORIGINS: "https://overtchat.e2e.test",
      OVERTCHAT_E2E_DISABLE_AUTH_RATE_LIMIT: "1",
      OVERTCHAT_MANAGEMENT_SECRET: "e2e-management-secret-1234567890123456",
      SANDBOX_URL: e2eSandboxUrl,
      SANDBOX_TOKEN: e2eSandboxToken,
      OVERTCHAT_E2E_GOOGLE_ORIGIN: e2eGoogleOrigin,
      // Look for due scheduled tasks often, so a spec does not wait half a minute.
      OVERTCHAT_SCHEDULED_TASKS_TICK_MS: "500",
      ...(redisUrl ? { REDIS_URL: redisUrl } : {}),
    },
  },
});
