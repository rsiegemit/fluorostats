// Where the end-to-end backend runs and what it serves. Shared by
// playwright.config.ts (which starts the server) and the tests.

import os from "node:os";
import path from "node:path";

export const PORT = 8776;
export const BASE_URL = `http://127.0.0.1:${PORT}`;
export const TOKEN = "e2e-token";
/** Recreated on every server start: `data/` (the only readable root) and `work/` (jobs). */
export const E2E_BASE = path.join(os.tmpdir(), "fluorostats-e2e");
