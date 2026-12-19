import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { offlineArgs, tempProfile, views } from "./helpers";

// Packaged smoke test: runs only after `pnpm package:dir` (unsigned macOS arm64 build).
const executablePath = resolve(
  import.meta.dirname,
  "../../apps/desktop/release/mac-arm64/MORPH.app/Contents/MacOS/MORPH",
);

test.skip(!existsSync(executablePath), "packaged build not present; run pnpm package:dir");

test("packaged app serves the static export with no Next server and starts the managed API", async () => {
  // Packaged builds ignore MORPH_USER_DATA_DIR by design; Chromium's standard switch isolates
  // the profile instead, so the test never touches the real MORPH profile (AD-41).
  const profile = realpathSync(tempProfile());
  const app = await electron.launch({
    executablePath,
    args: [...offlineArgs, `--user-data-dir=${profile}`],
  });
  try {
    const userData = await app.evaluate(({ app }) => app.getPath("userData"));
    expect(realpathSync(userData)).toBe(profile);
    expect(userData.startsWith(resolve(homedir(), "Library/Application Support"))).toBe(false);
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
    await page.keyboard.press("Escape");
    const fx = await startFixtureServer();
    try {
      await page.getByTestId("new-tab-input").fill(`${fx.origin}/a`);
      await page.getByTestId("new-tab-input").press("Enter");
      const morph = page.getByRole("button", { name: "Morph", exact: true });
      await expect(morph).toBeEnabled();
      const id = (await views(app)).attached[0]?.webContentsId;
      expect(id).toBeDefined();
      await morph.click();
      await expect(page.getByTestId("morph-view")).toContainText("Gateway credential unavailable");
      await expect(page.getByRole("button", { name: "Morph this page" })).toHaveCount(0);
      await page.getByRole("button", { name: "Original", exact: true }).click();
      await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(id);
    } finally {
      await fx.close();
    }
    // Raw capture and inspector controls stay development-only.
    expect(
      await app.evaluate(
        ({ Menu }) => !!Menu.getApplicationMenu()?.getMenuItemById("graph-inspector"),
      ),
    ).toBe(false);
    await expect
      .poll(() =>
        app.evaluate(() => performance.getEntriesByName("morph.sqlite.fts5.ready").length),
      )
      .toBe(1);
    expect(await page.evaluate(() => window.morph?.context.status())).toMatchObject({
      ok: false,
      error: { code: "capture.unavailable" },
    });
    expect(
      await page.evaluate(() =>
        window.morph?.analysis.cancel({ generationId: crypto.randomUUID() }),
      ),
    ).toMatchObject({ ok: false, error: { code: "capture.unavailable" } });
    const capture = await page.evaluate(() =>
      window.morph?.capture.page({ tabId: "tab_packaged-check", pageInstanceId: 1 }),
    );
    expect(capture).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "capture.unavailable" }),
    });
    const cancel = await page.evaluate(() =>
      window.morph?.capture.cancel({ tabId: "tab_packaged-check" }),
    );
    expect(cancel).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "capture.unavailable" }),
    });
    const observe = await page.evaluate(() =>
      window.morph?.capture.observe({
        tabId: "tab_packaged-check",
        pageInstanceId: 1,
        enabled: true,
      }),
    );
    expect(observe).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "capture.unavailable" }),
    });
    const loadMore = await page.evaluate(() =>
      window.morph?.capture.loadMore({ tabId: "tab_packaged-check", pageInstanceId: 1 }),
    );
    expect(loadMore).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "capture.unavailable" }),
    });
  } finally {
    await app.close();
  }
});
