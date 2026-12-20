import { defineConfig } from "vitest/config";

// Vite is present only as Vitest's test-runner dependency (AD-03). Next.js builds the app.
export default defineConfig({
  test: {
    include: [
      "packages/*/src/**/*.test.ts",
      "apps/*/src/**/*.test.ts",
      "apps/browser-ui/lib/**/*.test.ts",
    ],
    environment: "node",
    setupFiles: ["./tests/offline.ts"],
    passWithNoTests: false,
  },
});
