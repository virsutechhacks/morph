import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { captureWindow, clickMenu, launch, snapshot } from "./helpers";

/**
 * Captures the running app in light and dark themes with real websites (needs network).
 * Run with MORPH_CAPTURE_SCREENSHOTS=1; images go to docs/design/screenshots/.
 */
test.skip(!process.env.MORPH_CAPTURE_SCREENSHOTS, "set MORPH_CAPTURE_SCREENSHOTS=1 to capture");
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const out = resolve(
  import.meta.dirname,
  "../../docs/design/screenshots",
  process.env.MORPH_BEFORE === "1" ? "p14-before" : "p14-shell",
);
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  mkdirSync(out, { recursive: true });
  ({ app, page } = await launch(undefined, {}, "public"));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
});
test.afterAll(async () => {
  await app?.close();
});

const activeTab = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const openTab = async (url: string) => {
  await clickMenu(app, "new-tab");
  await page.getByTestId("palette-input").fill(url);
  await page.getByTestId("palette-input").press("Enter");
  await expect
    .poll(async () => (await activeTab())?.lifecycle, { timeout: 30_000 })
    .toMatch(/ready|failed/);
  await expect.poll(async () => (await activeTab())?.loading, { timeout: 30_000 }).toBe(false);
};
const settle = () => page.waitForTimeout(900);

test("set up a realistic session", async () => {
  await openTab("https://en.wikipedia.org/wiki/Main_Page");
  const main = await activeTab();
  await openTab("https://developer.mozilla.org/en-US/");
  await openTab("https://example.com");
  await openTab("https://news.ycombinator.com");
  await openTab("https://en.wikipedia.org/wiki/Web_browser");
  if (!main) throw new Error("no tab");
  await page.evaluate(
    (tabId) => window.morph?.browser.execute({ type: "tab.set-pinned", tabId, pinned: true }),
    main.id,
  );
  for (const title of ["MDN", "Hacker News"]) {
    const tab = (await snapshot(page)).tabs.find((t) => t.title.includes(title));
    if (tab)
      await page.evaluate(
        (tabId) => window.morph?.browser.execute({ type: "favorite.add", tabId }),
        tab.id,
      );
  }
  await expect.poll(async () => (await activeTab())?.favicon, { timeout: 15_000 }).not.toBeNull();
});

for (const theme of ["light", "dark"] as const) {
  test(`capture ${theme}`, async () => {
    await page.evaluate((t) => window.morph?.theme.set(t), theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const wiki = (await snapshot(page)).tabs.find((t) => t.title.startsWith("Web browser"));
    if (wiki)
      await page.evaluate(
        (tabId) => window.morph?.browser.execute({ type: "tab.select", tabId }),
        wiki.id,
      );
    await settle();
    await captureWindow(app, `${out}/${theme}-browsing.png`);

    await page.keyboard.press("Meta+k");
    await page.getByTestId("palette-input").fill("wiki");
    await settle();
    await captureWindow(app, `${out}/${theme}-palette.png`);
    await page.keyboard.press("Escape");

    await clickMenu(app, "settings");
    await page.getByRole("button", { name: "Appearance" }).click();
    await settle();
    await captureWindow(app, `${out}/${theme}-settings.png`);
    await page.keyboard.press("Escape");

    await clickMenu(app, "new-blank-tab");
    await expect(page.getByTestId("new-tab-page")).toBeVisible();
    await settle();
    await captureWindow(app, `${out}/${theme}-new-tab.png`);

    await page.getByTestId("new-tab-input").fill("https://expired.badssl.com/");
    await page.getByTestId("new-tab-input").press("Enter");
    await expect(page.getByTestId("load-failure")).toBeVisible({ timeout: 30_000 });
    await settle();
    await captureWindow(app, `${out}/${theme}-certificate-error.png`);
    await clickMenu(app, "close-tab");

    await clickMenu(app, "toggle-sidebar");
    await settle();
    await captureWindow(app, `${out}/${theme}-sidebar-hidden.png`);
    await clickMenu(app, "toggle-sidebar");
  });
}
