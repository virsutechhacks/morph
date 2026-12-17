import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

// Packaged smoke test: runs only after `pnpm package:dir` (unsigned macOS arm64 build).
const executablePath = resolve(
  import.meta.dirname,
  "../../apps/desktop/release/mac-arm64/MORPH.app/Contents/MacOS/MORPH",
);

test.skip(!existsSync(executablePath), "packaged build not present; run pnpm package:dir");

test("packaged app serves the static export with no Next server and starts the managed API", async () => {
  const app = await electron.launch({ executablePath });
  try {
    const page = await app.firstWindow();
    expect(page.url()).toBe("morph-app://ui/");
    expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true);
    await expect(page.getByTestId("bridge-state")).toHaveText("connected");
    await expect(page.getByTestId("api-state")).toHaveText("ready", { timeout: 20_000 });
    await expect(page.getByTestId("gateway-credential")).toHaveText("missing");
  } finally {
    await app.close();
  }
});
