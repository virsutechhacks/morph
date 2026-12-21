import { defineConfig } from "@playwright/test";

// Launch-film footage capture only. Requires a built app (`pnpm build`) and network access.
export default defineConfig({
  testDir: ".",
  timeout: 240_000,
  workers: 1,
  reporter: [["list"]],
});
