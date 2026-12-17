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
    // The browser shell renders only once the bridge delivered real state from main.
    await expect(page.getByTestId("sidebar")).toBeVisible();
    await expect(page.getByTestId("disconnected")).toHaveCount(0);
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()?.getMenuItemById("settings")?.click(),
    );
    await page.getByRole("button", { name: "About" }).click();
    await expect(page.getByTestId("api-state")).toHaveText("ready", { timeout: 20_000 });
    const credential = await page.evaluate(async () => {
      const result = await window.morph?.api.getState();
      return result?.ok && result.value.state === "ready"
        ? result.value.health.gatewayCredential
        : null;
    });
    expect(credential).toBe("missing");
  } finally {
    await app.close();
  }
});
