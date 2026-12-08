
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// Dev: run `fluorostats gui --no-browser --port 8765` and set FLUOROSTATS_TOKEN to
// the token it prints; the proxy forwards /api with that token.
const backend = process.env.FLUOROSTATS_URL ?? "http://127.0.0.1:8765";
const token = process.env.FLUOROSTATS_TOKEN ?? "";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    outDir: "../src/fluorostats/gui/static",
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5173,
    proxy: { "/api": { target: backend, headers: { "X-Fluorostats-Token": token } } },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: { modules: { classNameStrategy: "non-scoped" } },
  },
});
