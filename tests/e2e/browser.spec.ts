import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { closedPort, type FixtureServer, startFixtureServer } from "../fixtures/server";
import { clickMenu, inView, launch, snapshot, views } from "./helpers";

let fx: FixtureServer;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  fx = await startFixtureServer();
  ({ app, page } = await launch());
});
test.afterAll(async () => {
  await app?.close();
  await fx?.close();
});

const activeTab = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const waitForTitle = (title: string) =>
  expect.poll(async () => (await activeTab())?.title, { timeout: 10_000 }).toBe(title);
const openInNewTab = async (path: string) => {
  await clickMenu(app, "new-tab");
  await page.getByTestId("palette-input").fill(`${fx.origin}${path}`);
  await page.getByTestId("palette-input").press("Enter");
};

test("fresh launch shows the new-tab page with honest empty states and no website view", async () => {
  await expect(page.getByTestId("new-tab-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: "MORPH" })).toBeVisible();
  await expect(page.getByTestId("recent-empty")).toBeVisible();
  await expect(page.getByTestId("new-tab-intro")).toHaveText(
    "The web gives you pages. MORPH turns them into tools.",
  );
  await expect(page.getByTestId("new-tab-modes")).toContainText("Original shows the page");
  expect((await views(app)).attached).toHaveLength(0);
});

test("navigates a real native Chromium view sized to the canvas", async () => {
  await page.getByTestId("new-tab-input").fill(`${fx.origin}/a`);
  await page.getByTestId("new-tab-input").press("Enter");
  await waitForTitle("Fixture A");
  await expect(page.getByTestId("tab-row").first()).toContainText("Fixture A");
  await expect(page.getByTestId("insecure-indicator")).toBeVisible();
  const canvas = await page.getByTestId("canvas").boundingBox();
  const { attached } = await views(app);
  expect(attached).toHaveLength(1);
  expect(attached[0]?.url).toBe(`${fx.origin}/a`);
  expect(attached[0]?.bounds).toEqual({
    x: Math.round(canvas?.x ?? 0) + 1,
    y: Math.round(canvas?.y ?? 0) + 1,
    width: Math.round(canvas?.width ?? 0) - 2,
    height: Math.round(canvas?.height ?? 0) - 2,
  });
  await expect
    .poll(async () => (await activeTab())?.favicon)
    .toMatch(/^data:image\/svg\+xml;base64,/);
});

test("back and forward follow Chromium history", async () => {
  await inView(app, `document.getElementById("to-b").click()`);
  await waitForTitle("Fixture B");
  await expect(page.getByTestId("back-button")).toBeEnabled();
  await expect(page.getByTestId("forward-button")).toBeDisabled();
  await page.getByTestId("back-button").click();
  await waitForTitle("Fixture A");
  await expect(page.getByTestId("forward-button")).toBeEnabled();
  await page.getByTestId("forward-button").click();
  await waitForTitle("Fixture B");
  await page.getByTestId("back-button").click();
  await waitForTitle("Fixture A");
});

test("multiple tabs keep independent live pages without reloading on switch", async () => {
  await inView(
    app,
    `window.__marker = "tab-one"; document.getElementById("field").value = "typed"`,
  );
  const firstContents = (await views(app)).attached[0]?.webContentsId;
  const hitsBefore = fx.hits.get("/a");
  await openInNewTab("/b");
  await waitForTitle("Fixture B");
  const second = (await views(app)).attached[0]?.webContentsId;
  expect(second).not.toBe(firstContents);
  await page.getByTestId("tab-row").filter({ hasText: "Fixture A" }).click();
  await waitForTitle("Fixture A");
  expect((await views(app)).attached[0]?.webContentsId).toBe(firstContents);
  expect(await inView(app, `[window.__marker, document.getElementById("field").value]`)).toEqual([
    "tab-one",
    "typed",
  ]);
  expect(fx.hits.get("/a")).toBe(hitsBefore);
});

test("tabs reorder from the keyboard, close with neighbor fallback and reopen", async () => {
  await openInNewTab("/d");
  await waitForTitle("Fixture D");
  const titles = async () =>
    page
      .getByTestId("ordinary-tabs")
      .getByTestId("tab-row")
      .evaluateAll((rows) => rows.map((r) => r.textContent?.trim()));
  expect(await titles()).toEqual(["Fixture A", "Fixture B", "Fixture D"]);
  await page.getByTestId("tab-row").filter({ hasText: "Fixture D" }).focus();
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await expect.poll(titles).toEqual(["Fixture A", "Fixture D", "Fixture B"]);

  const before = (await views(app)).browsingContents;
  await page.getByTestId("tab-row").filter({ hasText: "Fixture D" }).click();
  await clickMenu(app, "close-tab");
  await expect.poll(titles).toEqual(["Fixture A", "Fixture B"]);
  await waitForTitle("Fixture B");
  await expect.poll(async () => (await views(app)).browsingContents).toBe(before - 1);

  await clickMenu(app, "reopen-closed-tab");
  await expect.poll(titles).toEqual(["Fixture A", "Fixture D", "Fixture B"]);
  await waitForTitle("Fixture D");
});

test("pin, duplicate and favorites through validated commands", async () => {
  const tab = await activeTab();
  if (!tab) throw new Error("no active tab");
  await page.evaluate(
    (id) => window.morph?.browser.execute({ type: "tab.set-pinned", tabId: id, pinned: true }),
    tab.id,
  );
  await expect(page.getByTestId("pinned-tabs").getByTestId("tab-row")).toHaveText(["Fixture D"]);
  await page.evaluate(
    (id) => window.morph?.browser.execute({ type: "tab.duplicate", tabId: id }),
    tab.id,
  );
  await expect
    .poll(async () => (await snapshot(page)).tabs.filter((t) => t.url === `${fx.origin}/d`).length)
    .toBe(2);
  await page.evaluate(
    (id) => window.morph?.browser.execute({ type: "favorite.add", tabId: id }),
    tab.id,
  );
  await expect(page.getByTestId("favorite")).toHaveCount(1);
  await clickMenu(app, "close-tab");
  await page.evaluate(
    (id) => window.morph?.browser.execute({ type: "tab.set-pinned", tabId: id, pinned: false }),
    tab.id,
  );
  await expect(page.getByTestId("pinned-tabs")).toHaveCount(0);
});

test("links that target a new window open as a tab after the opener", async () => {
  await page.getByTestId("tab-row").filter({ hasText: "Fixture A" }).click();
  await waitForTitle("Fixture A");
  const count = (await snapshot(page)).tabs.length;
  await inView(app, `document.getElementById("new-tab").click()`);
  await waitForTitle("Fixture C");
  const s = await snapshot(page);
  expect(s.tabs).toHaveLength(count + 1);
  const space = s.spaces[0];
  const order = space?.tabIds.map((id) => s.tabs.find((t) => t.id === id)?.title);
  const opener = order?.indexOf("Fixture A") ?? -1;
  expect(opener).toBeGreaterThanOrEqual(0);
  expect(order?.[opener + 1]).toBe("Fixture C");
});

test("same-document routes advance the navigation epoch; hash anchors do not", async () => {
  await page.getByTestId("address-field").click();
  await page.getByTestId("address-field").fill(`${fx.origin}/spa`);
  await page.getByTestId("address-field").press("Enter");
  await waitForTitle("Fixture SPA");
  const start = await activeTab();
  await inView(app, `document.getElementById("anchor").click()`);
  await expect.poll(async () => (await activeTab())?.url).toBe(`${fx.origin}/spa#section`);
  expect((await activeTab())?.navigationEpoch).toBe(start?.navigationEpoch);
  await inView(app, `document.getElementById("route").click()`);
  await expect.poll(async () => (await activeTab())?.url).toBe(`${fx.origin}/spa/route`);
  const routed = await activeTab();
  expect(routed?.navigationEpoch).toBe((start?.navigationEpoch ?? 0) + 1);
  expect(routed?.pageInstanceId).toBe(start?.pageInstanceId);
});

test("failed navigation is shown honestly with retry, and the native view is withdrawn", async () => {
  const port = await closedPort();
  await page.getByTestId("address-field").click();
  await page.getByTestId("address-field").fill(`http://127.0.0.1:${port}/`);
  await page.getByTestId("address-field").press("Enter");
  await expect(page.getByTestId("load-failure")).toBeVisible();
  await expect(page.getByTestId("load-failure")).toContainText("ERR_CONNECTION_REFUSED");
  expect((await views(app)).attached).toHaveLength(0);
  await page.getByTestId("retry-button").click();
  await expect(page.getByTestId("load-failure")).toBeVisible();
  await page.getByTestId("address-field").click();
  await page.getByTestId("address-field").fill(`${fx.origin}/b`);
  await page.getByTestId("address-field").press("Enter");
  await waitForTitle("Fixture B");
  expect((await views(app)).attached).toHaveLength(1);
});

test("non-web schemes, privileged origins, downloads and pop-up floods are blocked", async () => {
  await page.getByTestId("address-field").click();
  await page.getByTestId("address-field").fill("file:///etc/hosts");
  await page.getByTestId("address-field").press("Enter");
  await expect(page.getByTestId("shell-message")).toContainText(
    "file: addresses are not supported",
  );
  expect((await activeTab())?.url).toBe(`${fx.origin}/b`);

  await page.getByTestId("address-field").click();
  await page.getByTestId("address-field").fill(`${fx.origin}/a`);
  await page.getByTestId("address-field").press("Enter");
  await waitForTitle("Fixture A");
  // Chromium itself refuses file: links from web pages ("Not allowed to load local resource").
  const hits = fx.hits.get("/a");
  await inView(app, `document.getElementById("file-link").click()`);
  await page.waitForTimeout(300);
  expect((await activeTab())?.url).toBe(`${fx.origin}/a`);
  expect(await inView(app, "location.href")).toBe(`${fx.origin}/a`);
  expect(fx.hits.get("/a")).toBe(hits);
  // Navigations Chromium would attempt are vetted by main and reported on the tab.
  await inView(app, `document.getElementById("app-link").click()`);
  await expect(page.getByTestId("tab-notice")).toContainText("morph-app:");
  expect((await activeTab())?.url).toBe(`${fx.origin}/a`);
  await inView(app, `document.getElementById("download").click()`);
  await expect(page.getByTestId("tab-notice")).toContainText("Downloads are not supported");

  await page.getByTestId("address-field").click();
  await page.getByTestId("address-field").fill(`${fx.origin}/popups`);
  await page.getByTestId("address-field").press("Enter");
  await waitForTitle("Fixture Popups");
  const opener = await activeTab();
  const before = (await snapshot(page)).tabs.length;
  await inView(app, `document.getElementById("flood").click()`);
  // Three pop-ups open as tabs; the rest are blocked and reported on the opener tab.
  await expect.poll(async () => (await snapshot(page)).tabs.length).toBe(before + 3);
  await page.waitForTimeout(300);
  expect((await snapshot(page)).tabs.length).toBe(before + 3);
  await page.getByTestId("tab-row").filter({ hasText: "Fixture Popups" }).click();
  await expect(page.getByTestId("tab-notice")).toContainText("Blocked pop-ups from this page");
  expect((await activeTab())?.id).toBe(opener?.id);
});

test("website views are sandboxed, isolated and cannot reach the trusted bridge", async () => {
  await page.getByTestId("tab-row").filter({ hasText: "Fixture A" }).first().click();
  await waitForTitle("Fixture A");
  const globals = await inView(
    app,
    `({ morph: typeof window.morph, require: typeof window.require, process: typeof window.process,
        ipc: typeof window.ipcRenderer, electron: typeof window.electron })`,
  );
  expect(globals).toEqual({
    morph: "undefined",
    require: "undefined",
    process: "undefined",
    ipc: "undefined",
    electron: "undefined",
  });
  const prefs = await app.evaluate(({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const view = win?.contentView.children.find(
      (v): v is Electron.WebContentsView =>
        v instanceof WebContentsView && v.webContents.id !== win.webContents.id,
    );
    if (!win || !view) throw new Error("no attached website view");
    const p = (
      view.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> }
    ).getLastWebPreferences();
    return {
      sandbox: p.sandbox,
      contextIsolation: p.contextIsolation,
      nodeIntegration: p.nodeIntegration,
      webSecurity: p.webSecurity,
      preload: p.preload ?? null,
      sameSessionAsShell: view.webContents.session === win.webContents.session,
    };
  });
  expect(prefs).toEqual({
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
    preload: null,
    sameSessionAsShell: false,
  });
  expect(
    await inView(app, `navigator.permissions.query({ name: "geolocation" }).then((s) => s.state)`),
  ).toBe("denied");
});

test("invalid IPC commands are rejected by main", async () => {
  const results = await page.evaluate(async () => {
    const b = window.morph;
    if (!b) throw new Error("no bridge");
    return Promise.all([
      b.browser.execute({ type: "tab.select", tabId: "not a tab" } as never),
      b.browser.execute({ type: "tab.select", tabId: "tab_00000000-unknown" }),
      b.browser.execute({
        type: "tab.navigate",
        tabId: "tab_00000000-unknown",
        input: "",
      } as never),
      b.browser.execute({ type: "tab.evaluate", code: "1" } as never),
      b.view.setBounds({ x: -5, y: 0, width: 10, height: 10 }),
      b.view.setOverlays(["everything"] as never),
    ]);
  });
  expect(results.map((r) => (r.ok ? "ok" : r.error.code))).toEqual([
    "ipc.invalid_payload",
    "browser.unknown_tab",
    "ipc.invalid_payload",
    "ipc.invalid_payload",
    "ipc.invalid_payload",
    "ipc.invalid_payload",
  ]);
});

test("a crashed page shows recovery and reloads in a fresh process", async () => {
  const before = (await views(app)).attached[0]?.webContentsId;
  await app.evaluate(({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const view = win?.contentView.children.find(
      (v): v is Electron.WebContentsView =>
        v instanceof WebContentsView && v.webContents.id !== win.webContents.id,
    );
    view?.webContents.forcefullyCrashRenderer();
  });
  await expect(page.getByText("This page stopped unexpectedly")).toBeVisible();
  expect((await views(app)).attached).toHaveLength(0);
  await page.getByTestId("canvas").getByRole("button", { name: "Reload" }).click();
  await waitForTitle("Fixture A");
  const after = (await views(app)).attached[0]?.webContentsId;
  expect(after).toBeDefined();
  expect(after).not.toBe(before);
});
