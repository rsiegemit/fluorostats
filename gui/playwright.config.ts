import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASE_URL, E2E_BASE, PORT } from "./e2e/env";

// End-to-end tests drive the built interface (`npm run build` first) served by
// the real FastAPI backend over synthetic fixtures (scripts/e2e_server.py).
// FLUOROSTATS_PYTHON picks the interpreter that has fluorostats[gui] importable.

const here = path.dirname(fileURLToPath(import.meta.url));
const python = process.env.FLUOROSTATS_PYTHON ?? "python3";
const server = path.join(here, "scripts", "e2e_server.py");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // Each spec starts real analyses, and each analysis spreads over every core: more
  // browser workers than this starves the server and turns timeouts flaky. CI's 4-core
  // runner also hosts the backend, so it gets 2 (one browser per runner since the split).
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  // A 4-core CI runner hosts one browser's two workers and the backend, whose analyses take every
  // core: a test that takes 13 s on a laptop has taken 30 s there, so CI gets twice the time and the
  // same two retries on every browser. WebKit on Linux is the slowest there and gets half as long again
  timeout: process.env.CI ? (process.env.PW_PROJECT === "webkit" ? 90_000 : 60_000) : 30_000,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
    trace: "on-first-retry",
  },
  // Chromium, plus Firefox and WebKit (Safari's engine) so engine differences surface here.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1440, height: 900 } } },
    // WebKit's rare stalls need the first failure's trace (a retry that passes says nothing): only here, where they occur
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 }, trace: "retain-on-first-failure" } },
  ],
  webServer: {
    command: `"${python}" "${server}" "${E2E_BASE}" ${PORT}`,
    url: `${BASE_URL}/`,
    env: { PYTHONPATH: path.resolve(here, "..", "src") },
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
