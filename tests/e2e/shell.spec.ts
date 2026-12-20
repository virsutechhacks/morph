import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { type FixtureServer, startFixtureServer } from "../fixtures/server";
import { clickMenu, inView, launch, snapshot, views } from "./helpers";

let fx: FixtureServer;
let app: ElectronApplication;
let page: Page;
let userData: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  fx = await startFixtureServer();
  ({ app, page, userData } = await launch());
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
  await open("/a");
  await waitForTitle("Fixture A");
});
test.afterAll(async () => {
  await app?.close();
  await fx?.close();
});

const open = async (path: string) => {
  await clickMenu(app, "new-tab");
  await page.getByTestId("palette-input").fill(`${fx.origin}${path}`);
  await page.getByTestId("palette-input").press("Enter");
};
const activeTab = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const waitForTitle = (title: string) =>
  expect.poll(async () => (await activeTab())?.title, { timeout: 10_000 }).toBe(title);

/** The attached native view must sit exactly inside the canvas border. */
const expectViewFitsCanvas = () =>
  expect
    .poll(async () => {
      const box = await page.getByTestId("canvas").boundingBox();
      const view = (await views(app)).attached[0]?.bounds;
      if (!box || !view) return "missing";
      return {
        x: view.x - Math.round(box.x),
        y: view.y - Math.round(box.y),
        w: Math.round(box.width) - view.width,
        h: Math.round(box.height) - view.height,
      };
    })
    .toEqual({ x: 1, y: 1, w: 2, h: 2 });

test("the native view follows sidebar collapse, expand and resize", async () => {
  await expectViewFitsCanvas();
  const wide = (await views(app)).attached[0]?.bounds;

  // The sidebar animates; the native view must settle at the new canvas bounds.
  await clickMenu(app, "toggle-sidebar");
  await expect(page.locator("[data-sidebar]")).toHaveAttribute("data-sidebar", "hidden");
  await expect.poll(async () => (await views(app)).attached[0]?.bounds.x).toBe(9);
  await expectViewFitsCanvas();
  expect((await views(app)).attached[0]?.bounds.width).toBeGreaterThan(wide?.width ?? 0);

  await clickMenu(app, "toggle-sidebar");
  await expect(page.locator("[data-sidebar]")).toHaveAttribute("data-sidebar", "visible");
  await expect.poll(async () => (await views(app)).attached[0]?.bounds).toEqual(wide);
  await expectViewFitsCanvas();

  const resizer = page.getByTestId("sidebar-resizer");
  await resizer.focus();
  await page.keyboard.press("ArrowRight");
  await expect(resizer).toHaveAttribute("aria-valuenow", "252");
  await page.keyboard.press("ArrowRight");
  await expect(resizer).toHaveAttribute("aria-valuenow", "260");
  // Width preferences arrive before the CSS transition and native bounds settle.
  await expect.poll(() => resizer.evaluate((node) => node.getBoundingClientRect().right)).toBe(260);
  await expectViewFitsCanvas();
  const handle = await resizer.boundingBox();
  if (!handle) throw new Error("no resizer");
  await page.mouse.move(handle.x + 3, handle.y + 200);
  await page.mouse.down();
  await page.mouse.move(handle.x + 500, handle.y + 200, { steps: 4 });
  await page.mouse.up();
  // The offered range is 210–320 px (P14E).
  await expect(resizer).toHaveAttribute("aria-valuenow", "320");
  await expectViewFitsCanvas();
  await resizer.dblclick();
  await expect(resizer).toHaveAttribute("aria-valuenow", "244");
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const result = await window.morph?.preferences.get();
        return result?.ok ? result.value.sidebar.width : null;
      }),
    )
    .toBe(244);
});

test("window resizing keeps the view fitted and narrow windows hide the sidebar", async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1000, 680));
  await expectViewFitsCanvas();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(860, 640));
  await expect(page.locator("[data-sidebar]")).toHaveAttribute("data-sidebar", "hidden");
  await expectViewFitsCanvas();
  await clickMenu(app, "toggle-sidebar");
  await expect(page.locator("[data-sidebar]")).toHaveAttribute("data-sidebar", "visible");
  await expectViewFitsCanvas();
  await clickMenu(app, "toggle-sidebar");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
  await expect(page.locator("[data-sidebar]")).toHaveAttribute("data-sidebar", "visible");
  await expectViewFitsCanvas();
});

test("palette and settings detach the native view and restore it without reloading", async () => {
  await inView(app, `window.__marker = "kept"`);
  const id = (await views(app)).attached[0]?.webContentsId;
  const hits = fx.hits.get("/a");

  // A still frame of the page is painted beneath the overlay before the view is detached.
  await page.keyboard.press("Meta+k");
  await expect(page.getByTestId("palette-input")).toBeFocused();
  await expect(page.getByTestId("canvas-backdrop")).toHaveAttribute(
    "src",
    /^data:image\/jpeg;base64,/,
  );
  await expect.poll(async () => (await views(app)).attached).toHaveLength(0);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(id);
  await expect(page.getByTestId("canvas-backdrop")).toHaveCount(0);

  await clickMenu(app, "settings");
  await expect(page.getByTestId("settings-content")).toBeVisible();
  await expect.poll(async () => (await views(app)).attached).toHaveLength(0);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(id);

  expect(await inView(app, "window.__marker")).toBe("kept");
  expect(fx.hits.get("/a")).toBe(hits);
  await expectViewFitsCanvas();
});

test("the palette searches open tabs and runs only implemented commands", async () => {
  await open("/b");
  await waitForTitle("Fixture B");
  await page.keyboard.press("Meta+k");
  await page.getByTestId("palette-input").fill("Fixture A");
  await expect(page.getByTestId("palette-item").first()).toContainText("Search");
  await expect(page.getByTestId("palette-item").nth(1)).toContainText("Fixture A");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await waitForTitle("Fixture A");

  await page.keyboard.press("Meta+k");
  await page.getByTestId("palette-input").fill("morph");
  const morph = page.getByTestId("palette-item").filter({ hasText: "Morph This Page" });
  await expect(morph).toHaveAttribute("aria-disabled", "false");
  await morph.click();
  await expect(page.getByTestId("morph-view")).toBeVisible();
  await expect(page.getByTestId("morph-view")).toContainText(/HTTPS|isn't set up in this build/);
  // The unavailable state names its case and offers the way back (P14H).
  const unavailable = page.getByTestId("morph-unavailable");
  await expect(unavailable.getByRole("heading")).toHaveText(
    /^Morph (works on public pages|isn't set up)$/,
  );
  await expect(unavailable.getByRole("button", { name: "Show Original" })).toBeVisible();
  await expect.poll(async () => (await views(app)).attached.length).toBe(0);
  await unavailable.getByRole("button", { name: "Show Original" }).click();
  await expect(page.getByRole("button", { name: "Original", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectViewFitsCanvas();
});

test("light and dark themes apply to the shell from main", async () => {
  const set = (preference: "light" | "dark" | "system") =>
    page.evaluate((p) => window.morph?.theme.set(p), preference);
  // The chrome cross-fades between themes (P14E motion token "theme"); read settled values.
  const settled = async () => {
    let previous = "";
    for (let i = 0; i < 20; i++) {
      const value = await page
        .locator("[data-sidebar]")
        .evaluate((e) => getComputedStyle(e).backgroundColor);
      if (value === previous) return value;
      previous = value;
      await page.waitForTimeout(150);
    }
    return previous;
  };
  await set("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const dark = await settled();
  await set("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const light = await settled();
  expect(dark).not.toBe(light);
  await clickMenu(app, "settings");
  await page.getByRole("button", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("radio", { name: "System" }).click();
  await page.keyboard.press("Escape");
});

test("spaces keep their own tabs and switching swaps the native view", async () => {
  const first = await snapshot(page);
  const firstSpace = first.activeSpaceId;
  const firstView = (await views(app)).attached[0]?.webContentsId;

  await page.getByTestId("new-space-button").click();
  await expect.poll(async () => (await snapshot(page)).spaces.length).toBe(2);
  await expect(page.getByTestId("new-tab-page")).toBeVisible();
  expect((await views(app)).attached).toHaveLength(0);

  await page.getByTestId("space-name").dblclick();
  await page.keyboard.press("Meta+a");
  await page.keyboard.type("Research");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("space-name")).toHaveText("Research");

  await page.getByTestId("new-tab-input").fill(`${fx.origin}/c`);
  await page.getByTestId("new-tab-input").press("Enter");
  await waitForTitle("Fixture C");
  await expect(page.getByTestId("tab-row")).toHaveCount(1);
  const secondView = (await views(app)).attached[0]?.webContentsId;
  expect(secondView).not.toBe(firstView);

  await page.getByTestId("space-button").first().click();
  await expect.poll(async () => (await snapshot(page)).activeSpaceId).toBe(firstSpace);
  await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(firstView);
  await expect(page.getByTestId("tab-row")).toHaveCount(2);

  const tab = await activeTab();
  const research = (await snapshot(page)).spaces.find((s) => s.name === "Research");
  await page.evaluate(
    ([tabId, spaceId]) =>
      window.morph?.browser.execute({ type: "tab.move-to-space", tabId, spaceId } as never),
    [tab?.id, research?.id],
  );
  await expect(page.getByTestId("tab-row")).toHaveCount(1);
  await expect
    .poll(
      async () => (await snapshot(page)).spaces.find((s) => s.name === "Research")?.tabIds.length,
    )
    .toBe(2);
});

test("session metadata persists and restores lazily after relaunch", async () => {
  const before = await snapshot(page);
  await page.evaluate(() =>
    window.morph?.preferences.set({ search: { engine: "brave" }, sidebar: { width: 280 } }),
  );
  await app.close();

  const stored = readFileSync(join(userData, "browser-session.json"), "utf8");
  // Browser metadata only: no page content, form values or scripts' state.
  const session = JSON.parse(stored);
  expect(session.version).toBe(1);
  for (const space of session.spaces)
    for (const tab of space.tabs)
      expect(Object.keys(tab).sort()).toEqual(["favicon", "id", "pinned", "title", "url"]);
  expect(stored).not.toContain("typed");
  expect(stored).not.toContain("kept");

  const hits = { a: fx.hits.get("/a"), b: fx.hits.get("/b"), c: fx.hits.get("/c") };
  ({ app, page } = await launch(userData));
  const after = await snapshot(page);
  expect(after.spaces.map((s) => s.name)).toEqual(before.spaces.map((s) => s.name));
  expect(after.activeSpaceId).toBe(before.activeSpaceId);
  expect(after.tabs.map((t) => t.url).sort()).toEqual(before.tabs.map((t) => t.url).sort());
  await expect(page.getByTestId("sidebar-resizer")).toHaveAttribute("aria-valuenow", "280");
  await expect(
    page.getByTestId("new-tab-input").or(page.getByTestId("address-field")),
  ).toBeVisible();

  // Only the active tab loads; background tabs wait until selected.
  const unloaded = after.tabs.filter((t) => t.lifecycle === "unloaded");
  expect(unloaded.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const loadedNow = ["a", "b", "c"].filter(
    (k) => fx.hits.get(`/${k}`) !== hits[k as keyof typeof hits],
  );
  expect(loadedNow.length).toBeLessThanOrEqual(1);

  const background = unloaded[0];
  if (!background) throw new Error("no unloaded tab");
  await page.evaluate(
    (tabId) => window.morph?.browser.execute({ type: "tab.select", tabId }),
    background.id,
  );
  await expect
    .poll(async () => (await snapshot(page)).tabs.find((t) => t.id === background.id)?.lifecycle)
    .toBe("ready");
  expect((await views(app)).attached).toHaveLength(1);
  expect((await views(app)).attached[0]?.url).toBe(background.url);
});

test("organization-only startup keeps spaces and pinned tabs but not ordinary tabs", async () => {
  const s = await snapshot(page);
  const keep = s.tabs[0];
  if (!keep) throw new Error("no tab");
  await page.evaluate(
    (tabId) => window.morph?.browser.execute({ type: "tab.set-pinned", tabId, pinned: true }),
    keep.id,
  );
  await page.evaluate(() =>
    window.morph?.preferences.set({ startup: { restore: "organization" } }),
  );
  await app.close();
  ({ app, page } = await launch(userData));
  const after = await snapshot(page);
  expect(after.spaces.map((x) => x.name)).toEqual(s.spaces.map((x) => x.name));
  expect(after.tabs.map((t) => t.url)).toEqual([keep.url]);
  expect(after.tabs[0]?.pinned).toBe(true);
});

test("browser shortcuts are menu accelerators and ⌘K stays with web pages", async () => {
  const accelerators = await app.evaluate(({ Menu }) => {
    const out: Record<string, { accelerator: string | null; registered: boolean }> = {};
    const walk = (menu: Electron.Menu | null | undefined) => {
      for (const item of menu?.items ?? []) {
        if (item.id && item.accelerator)
          out[item.id] = {
            accelerator: String(item.accelerator),
            registered: item.registerAccelerator !== false,
          };
        walk(item.submenu);
      }
    };
    walk(Menu.getApplicationMenu());
    return out;
  });
  expect(accelerators).toMatchObject({
    "new-tab": { accelerator: "CmdOrCtrl+T", registered: true },
    "close-tab": { accelerator: "CmdOrCtrl+W", registered: true },
    "reopen-closed-tab": { accelerator: "CmdOrCtrl+Shift+T", registered: true },
    "open-location": { accelerator: "CmdOrCtrl+L", registered: true },
    "toggle-sidebar": { accelerator: "CmdOrCtrl+Shift+L", registered: true },
    back: { accelerator: "CmdOrCtrl+[", registered: true },
    forward: { accelerator: "CmdOrCtrl+]", registered: true },
    settings: { accelerator: "CmdOrCtrl+,", registered: true },
    "command-palette": { accelerator: "CmdOrCtrl+K", registered: false },
  });

  await open("/a");
  await waitForTitle("Fixture A");
  await inView(
    app,
    `window.__k = 0; addEventListener("keydown", (e) => { if (e.metaKey && e.key === "k") window.__k++; })`,
  );
  await app.evaluate(({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const view = win?.contentView.children.find(
      (v): v is Electron.WebContentsView =>
        v instanceof WebContentsView && v.webContents.id !== win.webContents.id,
    );
    view?.webContents.focus();
    view?.webContents.sendInputEvent({ type: "keyDown", keyCode: "K", modifiers: ["meta"] });
    view?.webContents.sendInputEvent({ type: "keyUp", keyCode: "K", modifiers: ["meta"] });
  });
  await expect.poll(() => inView(app, "window.__k")).toBe(1);
  await expect(page.getByTestId("palette-input")).toHaveCount(0);

  await clickMenu(app, "open-location");
  await expect(page.getByTestId("address-field")).toBeFocused();
  await page.keyboard.press("Escape");
});

test("layout holds at 1440x900, 1280x800 and the minimum window without overflow", async () => {
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [800, 560],
  ] as const) {
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(...size),
      [width, height] as [number, number],
    );
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    const metrics = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      overflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    }));
    expect(metrics).toEqual({ overflowX: 0, overflowY: 0 });
    await expect(page.getByTestId("toolbar")).toBeInViewport();
    await expectViewFitsCanvas();
    const canvas = await page.getByTestId("canvas").boundingBox();
    expect(canvas?.width).toBeGreaterThan(400);
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
});

test("an API outage leaves normal browsing working", async () => {
  const killed = await app.evaluate(({ app: electronApp }) => {
    const utility = electronApp
      .getAppMetrics()
      .filter((m) => m.type === "Utility" && m.name?.includes("API"));
    for (const m of utility) process.kill(m.pid);
    return utility.length;
  });
  expect(killed).toBe(1);
  await open("/d");
  await waitForTitle("Fixture D");
  expect((await views(app)).attached[0]?.url).toBe(`${fx.origin}/d`);
  await clickMenu(app, "settings");
  await page.getByRole("button", { name: "About" }).click();
  await expect(page.getByTestId("api-state")).not.toHaveText("ready", { timeout: 10_000 });
  await page.keyboard.press("Escape");
});
