import { defineConfig } from "@playwright/test";

// Electron end-to-end tests (AD-22). Requires `pnpm build` first.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  reporter: [["list"]],
});
