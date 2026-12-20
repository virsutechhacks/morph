import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { captureNative, chooseFocus, clickMenu, launch, snapshot, submitMorph } from "./helpers";

/**
 * Phase 14E shell captures from the real application on real public pages. The same script
 * produces the "before" set (current shell) and the "after" set (MORPH_P14E_PHASE=after), so the
 * two are comparable. Morph results come from the development-only deterministic replay
 * (MORPH_REPLAY_FILE): no Gateway request is possible, and those captures are labelled replay.
 * Each capture records whether it is the native window (with macOS's own window controls) or a
 * composited capture. Opt-in: MORPH_P14E_CAPTURE=1 (opens real public sites).
 */
test.skip(!process.env.MORPH_P14E_CAPTURE, "set MORPH_P14E_CAPTURE=1 to capture");
test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

const phase = process.env.MORPH_P14E_PHASE === "after" ? "after" : "before";
const after = phase === "after";
const out = resolve(import.meta.dirname, "../../docs/design/screenshots/p14e", phase);
const replay = resolve(import.meta.dirname, "../fixtures/replay/photosynthesis-neon.json");
const objective =
  "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.";
const manifest: Record<string, string> = {};

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  mkdirSync(out, { recursive: true });
  ({ app, page } = await launch(undefined, { MORPH_REPLAY_FILE: replay }, "public"));
  await size(1440, 900);
});
test.afterAll(async () => {
  writeFileSync(resolve(out, "manifest.json"), `${JSON.stringify({ phase, manifest }, null, 2)}\n`);
  await app?.close();
});

const size = (w: number, h: number) =>
  app.evaluate(
    ({ BrowserWindow }, [width, height]) => {
      BrowserWindow.getAllWindows()[0]?.setSize(width, height);
    },
    [w, h] as const,
  );
const theme = async (t: "light" | "dark") => {
  await page.evaluate((x) => window.morph?.theme.set(x), t);
  await expect(page.locator("html")).toHaveAttribute("data-theme", t);
};
const shot = async (name: string) => {
  await page.waitForTimeout(700);
  manifest[name] = await captureNative(app, resolve(out, `${name}.png`));
};
const active = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const open = async (url: string) => {
  await page.evaluate((input) => window.morph?.browser.execute({ type: "tab.create", input }), url);
  await expect
    .poll(async () => (await active())?.lifecycle, { timeout: 30_000 })
    .toMatch(/ready|failed/);
  await expect.poll(async () => (await active())?.loading, { timeout: 30_000 }).toBe(false);
};
const select = (title: string) =>
  snapshot(page).then((s) => {
    const tab = s.tabs.find((t) => t.title.startsWith(title));
    return tab
      ? page.evaluate(
          (tabId) => window.morph?.browser.execute({ type: "tab.select", tabId }),
          tab.id,
        )
      : null;
  });

test("a realistic session: favorites, pinned and open tabs, two spaces", async () => {
  await open("https://github.com/");
  await open("https://en.wikipedia.org/wiki/Main_Page");
  await open("https://developer.mozilla.org/en-US/");
  await open("https://news.ycombinator.com");
  await open("https://en.wikipedia.org/wiki/Photosynthesis");
  const s = await snapshot(page);
  for (const title of ["GitHub", "Wikipedia, the free", "MDN"]) {
    const tab = s.tabs.find((t) => t.title.includes(title));
    if (tab)
      await page.evaluate(
        (tabId) => window.morph?.browser.execute({ type: "favorite.add", tabId }),
        tab.id,
      );
  }
  const hn = s.tabs.find((t) => t.title.includes("Hacker News"));
  if (hn)
    await page.evaluate(
      (tabId) => window.morph?.browser.execute({ type: "tab.set-pinned", tabId, pinned: true }),
      hn.id,
    );
  await page.evaluate(() => window.morph?.browser.execute({ type: "space.create", name: "Work" }));
  const first = (await snapshot(page)).spaces[0];
  if (first)
    await page.evaluate(
      (spaceId) => window.morph?.browser.execute({ type: "space.select", spaceId }),
      first.id,
    );
  await select("Photosynthesis");
  await expect.poll(async () => (await active())?.favicon, { timeout: 15_000 }).not.toBeNull();
});

test("default browser in light and dark, original page", async () => {
  await theme("light");
  await shot("01-default-light");
  await theme("dark");
  await shot("02-default-dark");
  await theme("light");
  await select("Hacker News");
  await shot("03-tabs-pinned-favorites");
  await select("Photosynthesis");
  await shot("04-original-page");
});

test("space themes and the appearance popover", async () => {
  test.skip(!after, "personalization exists only after Phase 14E");
  const pick = async (palette: string, mode: "light" | "dark") => {
    await theme(mode);
    await page.getByTestId("appearance-button").click();
    await expect(page.getByTestId("appearance-popover")).toBeVisible();
    await page.getByRole("radio", { name: palette }).click();
  };
  await pick("Lavender", "light");
  await shot("05-appearance-popover");
  await page.keyboard.press("Escape");
  await shot("06-theme-lavender-light");
  await pick("Sage", "dark");
  await page.keyboard.press("Escape");
  await shot("07-theme-sage-dark");
  await pick("Ocean", "light");
  await page.getByRole("switch", { name: "Gradient" }).click();
  await page.keyboard.press("Escape");
  await shot("08-theme-ocean-gradient-light");
  await pick("Sand", "dark");
  await page.keyboard.press("Escape");
  await shot("09-theme-sand-dark");
  await pick("Mist", "light");
  await page.keyboard.press("Escape");
});

test("command palette, new tab, settings, collapsed sidebar", async () => {
  await theme("light");
  await clickMenu(app, "new-tab");
  await expect(page.getByTestId("palette-input")).toBeVisible();
  await page.getByTestId("palette-input").fill("wiki");
  await shot("10-command-palette");
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.morph?.browser.execute({ type: "tab.create" }));
  await expect(page.getByTestId("new-tab-page")).toBeVisible();
  await shot("11-new-tab");
  await page.evaluate(async () => {
    const s = await window.morph?.browser.getState();
    const id = s?.ok && s.value.tabs.find((t) => t.lifecycle === "new")?.id;
    if (id) await window.morph?.browser.execute({ type: "tab.close", tabId: id });
  });
  await select("Photosynthesis");
  await clickMenu(app, "settings");
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot("12-settings");
  await page.keyboard.press("Escape");
  await clickMenu(app, "toggle-sidebar");
  await shot("13-sidebar-collapsed");
  await clickMenu(app, "toggle-sidebar");
});

test("Morph replay result, refinement and source inspection", async () => {
  await theme("light");
  await select("Photosynthesis");
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  const view = page.getByTestId("morph-view");
  await expect(view).toBeVisible();
  // The first request is made from the intro form; Refine appears once a result exists.
  await chooseFocus(view, objective);
  await submitMorph(view);
  await expect(view).toHaveAttribute("data-state", "completed", { timeout: 60_000 });
  await expect(view.locator(".mu-hero .mu-media img")).toBeVisible({ timeout: 15_000 });
  await view.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
  await shot("14-morph-replay-result");
  if (after) {
    await shot("15-refine-collapsed");
    await view.getByTestId("refine-toggle").click();
    await expect(view.getByTestId("refine-composer")).toBeVisible();
    await shot("16-refine-expanded");
    await page.keyboard.press("Escape");
  } else {
    await view.locator("footer").scrollIntoViewIfNeeded();
    await shot("15-16-refine-footer");
  }
  await view.getByRole("button", { name: "Sources" }).click();
  await expect(page.getByLabel("Source inspection")).toBeVisible();
  await shot("17-source-inspection");
  await page.getByLabel("Close sources").click();
  await theme("dark");
  await shot("18-morph-replay-dark");
  await theme("light");
});

test("responsive window sizes", async () => {
  for (const [w, h] of [
    [1280, 800],
    [1024, 768],
    [820, 700],
  ] as const) {
    await size(w, h);
    await page.waitForTimeout(500);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await shot(`19-size-${w}x${h}`);
  }
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await shot("20-narrow-original");
  await size(1440, 900);
});
