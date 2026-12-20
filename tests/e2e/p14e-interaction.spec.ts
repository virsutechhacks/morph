import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { type FixtureServer, startFixtureServer } from "../fixtures/server";
import { clickMenu, inView, launch, snapshot, views } from "./helpers";

/**
 * Phase 14E browser experience, offline against local fixtures (no network, no Gateway).
 * Personalization is purely visual: it persists per space through main's validated preferences
 * and never reloads a page, swaps the native view, captures or starts a generation.
 */
let fx: FixtureServer;
let app: ElectronApplication;
let page: Page;
let userData: string;
const progress: string[] = [];

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  fx = await startFixtureServer();
  ({ app, page, userData } = await launch());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
  await clickMenu(app, "new-tab");
  await page.getByTestId("palette-input").fill(`${fx.origin}/a`);
  await page.getByTestId("palette-input").press("Enter");
  await expect
    .poll(async () => (await snapshot(page)).tabs.find((t) => t.title === "Fixture A")?.lifecycle)
    .toBe("ready");
  // Any Morph or workspace progress would mean a visual change started work.
  await page.exposeFunction("__p14eProgress", (state: string) => progress.push(state));
  await page.evaluate(() => {
    const record = (window as unknown as { __p14eProgress: (s: string) => void }).__p14eProgress;
    window.morph?.generation.onProgress((event) => record(event.state));
  });
});
test.afterAll(async () => {
  await app?.close();
  await fx?.close();
});

const chrome = () =>
  page
    .locator("[data-sidebar]")
    .evaluate((e) => getComputedStyle(e).getPropertyValue("--shell-chrome").trim());
const stored = () =>
  page.evaluate(async () => {
    const result = await window.morph?.preferences.get();
    return result?.ok ? result.value.appearance.spaces : null;
  });

test("a space palette previews live, saves on close and changes nothing else", async () => {
  await inView(app, `window.__marker = "kept"`);
  const view = (await views(app)).attached[0]?.webContentsId;
  const hits = fx.hits.get("/a");
  const before = await chrome();
  const space = (await snapshot(page)).activeSpaceId;

  await page.getByTestId("appearance-button").click();
  const popover = page.getByTestId("appearance-popover");
  await expect(popover).toBeVisible();
  // The popover is a transient surface over the canvas: the native view is detached meanwhile.
  await expect.poll(async () => (await views(app)).attached).toHaveLength(0);
  await popover.getByRole("radio", { name: "Sage" }).check();
  await expect.poll(chrome).not.toBe(before);
  const preview = await chrome();
  // Not saved until the popover closes.
  expect((await stored())?.[space]).toBeUndefined();
  await popover.getByRole("switch", { name: "Gradient" }).click();
  await popover.getByLabel("Tint intensity").fill("80");
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect
    .poll(async () => (await stored())?.[space])
    .toEqual({ palette: "sage", custom: null, gradient: true, intensity: 80 });
  await expect(page.locator("[data-sidebar]")).toHaveAttribute("data-gradient", "true");
  expect(await chrome()).not.toBe(before);
  expect(preview).toMatch(/^#[0-9A-F]{6}$/);

  // The same document comes back without a reload, and no work started.
  await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(view);
  expect(await inView(app, "window.__marker")).toBe("kept");
  expect(fx.hits.get("/a")).toBe(hits);
  expect(progress).toEqual([]);
});

test("each space keeps its own appearance and Reset returns to the default", async () => {
  const first = (await snapshot(page)).activeSpaceId;
  const sage = await chrome();
  await page.getByTestId("new-space-button").click();
  await expect.poll(async () => (await snapshot(page)).spaces.length).toBe(2);
  const second = await chrome();
  expect(second).not.toBe(sage);
  await page.getByTestId("appearance-button").click();
  await page.getByTestId("appearance-popover").getByRole("radio", { name: "Rose" }).check();
  await page.getByRole("button", { name: "Done" }).click();
  const rose = await chrome();
  await page.evaluate(
    (spaceId) => window.morph?.browser.execute({ type: "space.select", spaceId }),
    first,
  );
  await expect.poll(chrome).toBe(sage);
  const spaces = await stored();
  expect(Object.keys(spaces ?? {})).toHaveLength(2);
  await page.getByTestId("appearance-button").click();
  await page.getByRole("button", { name: "Reset to Default" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect.poll(async () => (await stored())?.[first]).toBeUndefined();
  expect(rose).not.toBe(sage);
  expect(progress).toEqual([]);
});

test("main rejects invalid appearance values and keeps the stored ones", async () => {
  const before = await stored();
  const space = (await snapshot(page)).activeSpaceId;
  for (const bad of [
    { palette: "custom", custom: "red", gradient: false, intensity: 50 },
    { palette: "custom", custom: null, gradient: false, intensity: 50 },
    { palette: "neon", custom: null, gradient: false, intensity: 50 },
    { palette: "sage", custom: null, gradient: false, intensity: 140 },
    { palette: "sage", custom: null, gradient: "yes", intensity: 40 },
  ]) {
    const result = await page.evaluate(
      ({ spaceId, value }) =>
        window.morph?.preferences.set({
          appearance: { spaces: { [spaceId]: value } },
        } as never),
      { spaceId: space, value: bad },
    );
    expect(result?.ok, JSON.stringify(bad)).toBe(false);
  }
  expect(await stored()).toEqual(before);
});

test("appearance survives a restart; existing users get safe defaults", async () => {
  const spaces = await stored();
  await app.close();
  ({ app, page } = await launch(userData));
  await expect(page.getByTestId("sidebar")).toBeVisible();
  expect(await stored()).toEqual(spaces);
  const prefs = await page.evaluate(async () => {
    const result = await window.morph?.preferences.get();
    return result?.ok ? result.value : null;
  });
  expect(prefs?.morph).toEqual({ disclosureAcknowledged: false });
  expect(prefs?.sidebar.width).toBe(244);
});

test("reduced motion removes chrome transitions and animations", async () => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const durations = await page.evaluate(() => {
    const row = document.querySelector("[data-testid='new-tab-button']") as HTMLElement;
    const shell = document.querySelector("[data-sidebar]") as HTMLElement;
    return [getComputedStyle(row).transitionDuration, getComputedStyle(shell).transitionDuration];
  });
  for (const value of durations)
    expect(value.split(",").every((d) => Number.parseFloat(d) === 0)).toBe(true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test("Increase Contrast makes secondary labels primary and drops translucency", async () => {
  await page.emulateMedia({ contrast: "more" });
  // The media listener updates the chrome on the next render.
  await expect
    .poll(() =>
      page.locator("[data-sidebar]").evaluate((e) => {
        const style = getComputedStyle(e);
        return (
          style.getPropertyValue("--shell-label-secondary").trim() ===
          style.getPropertyValue("--shell-label").trim()
        );
      }),
    )
    .toBe(true);
  await page.emulateMedia({ contrast: "no-preference" });
});

test("the palette offers the real P14E commands and Settings keeps every section", async () => {
  await page.keyboard.press("Meta+k");
  await page.getByTestId("palette-input").fill("appearance");
  await expect(
    page.getByTestId("palette-item").filter({ hasText: "Customize Space Appearance" }),
  ).toHaveAttribute("aria-disabled", "false");
  await page.getByTestId("palette-input").fill("workspace");
  await expect(
    page.getByTestId("palette-item").filter({ hasText: "Create Workspace from Tabs" }),
  ).toHaveAttribute("aria-disabled", "false");
  await page.keyboard.press("Escape");
  await clickMenu(app, "settings");
  const nav = page.getByRole("navigation", { name: "Settings sections" });
  for (const label of [
    "General",
    "Appearance",
    "Tabs and Spaces",
    "Morph",
    "Privacy and Security",
    "API connection",
    "Keyboard Shortcuts",
    "About",
  ])
    await expect(nav.getByRole("button", { name: label, exact: true })).toBeVisible();
  await nav.getByRole("button", { name: "Morph", exact: true }).click();
  const ask = page.getByRole("switch").first();
  await expect(ask).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
});
