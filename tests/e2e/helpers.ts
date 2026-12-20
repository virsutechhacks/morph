import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";

export const desktopDir = resolve(import.meta.dirname, "../../apps/desktop");

export interface Launched {
  app: ElectronApplication;
  page: Page;
  userData: string;
}

/** A fresh, isolated profile directory. Tests never use the real MORPH profile (AD-41). */
export const tempProfile = (): string => mkdtempSync(join(tmpdir(), "morph-e2e-"));

/**
 * Environment for a development build: an isolated profile and always the built static export,
 * never a dev server, even if one is configured in the shell.
 */
export function testEnv(userData: string, extra: Record<string, string> = {}) {
  const env: Record<string, string> = { ...extra, MORPH_USER_DATA_DIR: userData };
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && key !== "MORPH_DEV_SERVER_URL") env[key] ??= value;
  return env;
}

// Fail closed for Chromium traffic except loopback fixture servers. Only the
// separately gated public suites opt in to an external browsing session.
export const offlineArgs = [
  "--proxy-server=http://127.0.0.1:0",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost",
];
/** safeStorage uses Chromium's mock keychain in tests, never the user's real keychain (AD-41). */
export const keychainArgs = ["--use-mock-keychain"];

/** Launches the built desktop app against the static export with an isolated profile. */
export async function launch(
  userData = tempProfile(),
  extraEnv: Record<string, string> = {},
  network: "local" | "public" = "local",
): Promise<Launched> {
  const app = await electron.launch({
    args: [...keychainArgs, ...(network === "public" ? [] : offlineArgs), desktopDir],
    env: testEnv(userData, extraEnv),
  });
  const page = await app.firstWindow();
  await expect(page.getByTestId("canvas")).toBeVisible();
  return { app, page, userData };
}

export interface ViewInfo {
  attached: {
    url: string;
    webContentsId: number;
    bounds: { x: number; y: number; width: number; height: number };
  }[];
  browsingContents: number;
}

/** Native views currently attached to the window, and live website webContents overall. */
export function views(app: ElectronApplication): Promise<ViewInfo> {
  return app.evaluate(({ BrowserWindow, WebContentsView, webContents }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error("no window");
    const attached = win.contentView.children
      .filter(
        (v): v is Electron.WebContentsView =>
          v instanceof WebContentsView && v.webContents.id !== win.webContents.id,
      )
      .map((v) => ({
        url: v.webContents.getURL(),
        webContentsId: v.webContents.id,
        bounds: v.getBounds(),
      }));
    // Website contents live in the separate browsing session; the trusted shell does not.
    const browsingContents = webContents
      .getAllWebContents()
      .filter((wc) => wc.session !== win.webContents.session).length;
    return { attached, browsingContents };
  });
}

/** Runs script in the attached website view (test-only inspection through Electron main). */
export function inView<T>(app: ElectronApplication, script: string): Promise<T> {
  return app.evaluate(async ({ BrowserWindow, WebContentsView }, code) => {
    const win = BrowserWindow.getAllWindows()[0];
    const view = win?.contentView.children.find(
      (v): v is Electron.WebContentsView =>
        v instanceof WebContentsView && v.webContents.id !== win.webContents.id,
    );
    if (!view) throw new Error("no attached website view");
    return view.webContents.executeJavaScript(code, true);
  }, script) as Promise<T>;
}

export async function clickMenu(app: ElectronApplication, id: string): Promise<void> {
  await app.evaluate(({ Menu }, menuId) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(menuId);
    if (!item) throw new Error(`menu item ${menuId} missing`);
    item.click();
  }, id);
}

export async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const result = await window.morph?.browser.getState();
    if (!result?.ok) throw new Error("no browser state");
    return result.value;
  });
}

/**
 * Composites the trusted shell capture and the attached native website view at its real bounds
 * (radius-clipped like the native view). macOS draws the traffic-light window controls outside
 * both surfaces, so they are not part of this capture.
 */
export async function captureWindow(app: ElectronApplication, path: string): Promise<void> {
  const dataUrl = await app.evaluate(async ({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error("no window");
    const [width = 0, height = 0] = win.getContentSize();
    const base = await win.webContents.capturePage();
    const layers: { url: string; x: number; y: number; w: number; h: number; r: number }[] = [
      { url: base.toDataURL(), x: 0, y: 0, w: width, h: height, r: 0 },
    ];
    for (const view of win.contentView.children) {
      if (!(view instanceof WebContentsView) || view.webContents.id === win.webContents.id)
        continue;
      const image = await view.webContents.capturePage();
      const b = view.getBounds();
      layers.push({ url: image.toDataURL(), x: b.x, y: b.y, w: b.width, h: b.height, r: 13 });
    }
    const scale = base.getSize().width / width || 1;
    const composer = new BrowserWindow({
      show: false,
      width,
      height,
      webPreferences: { offscreen: true },
    });
    await composer.loadURL("data:text/html,<canvas></canvas>");
    const png = await composer.webContents.executeJavaScript(`(async () => {
      const layers = ${JSON.stringify(layers)}; const s = ${scale};
      const c = document.querySelector('canvas'); c.width = ${width} * s; c.height = ${height} * s;
      const g = c.getContext('2d');
      for (const l of layers) {
        const img = new Image(); img.src = l.url; await img.decode();
        g.save();
        if (l.r) { g.beginPath(); g.roundRect(l.x * s, l.y * s, l.w * s, l.h * s, l.r * s); g.clip(); }
        g.drawImage(img, l.x * s, l.y * s, l.w * s, l.h * s);
        g.restore();
      }
      return c.toDataURL('image/png');
    })()`);
    composer.destroy();
    return png as string;
  });
  writeFileSync(path, Buffer.from(dataUrl.split(",")[1] ?? "", "base64"));
}

/**
 * Captures the real native window, including macOS's own traffic-light controls, through the
 * system screencapture tool and the window's CGWindowID. Needs Screen Recording permission for
 * the process running the tests; when that is unavailable it falls back to the composited
 * capture above and reports "composited" so the caller can disclose it.
 */
export async function captureNative(
  app: ElectronApplication,
  path: string,
): Promise<"native" | "composited"> {
  const source = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.focus();
    return win?.getMediaSourceId() ?? "";
  });
  const windowId = /^window:(\d+):/.exec(source)?.[1];
  if (process.platform === "darwin" && windowId) {
    const result = spawnSync("screencapture", ["-x", "-o", `-l${windowId}`, path]);
    if (result.status === 0 && existsSync(path) && statSync(path).size > 10_000) return "native";
  }
  await captureWindow(app, path);
  return "composited";
}

/**
 * P14E Morph start with a chosen focus. A first-ever Morph shows the one-time Gateway notice:
 * "Choose Focus…" opens the objective. Once a result exists, the Refine composer opens it.
 * The caller then submits with `submitMorph`.
 */
export async function chooseFocus(view: Locator, objective: string): Promise<void> {
  const choose = view.getByTestId("morph-choose");
  const refine = view.getByTestId("refine-toggle");
  await expect(choose.or(refine)).toBeVisible();
  if (await choose.isVisible()) await choose.click();
  else await refine.click();
  await view.getByRole("textbox", { name: "Objective", exact: true }).fill(objective);
}
export async function submitMorph(view: Locator): Promise<void> {
  await view.getByRole("button", { name: /^(Morph|Refine)$/ }).click();
}
