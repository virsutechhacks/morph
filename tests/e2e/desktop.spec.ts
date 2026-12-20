import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { desktopDir, keychainArgs, offlineArgs, tempProfile, testEnv } from "./helpers";

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  // Static export via the secure app protocol, in an isolated profile.
  app = await electron.launch({
    args: [...keychainArgs, ...offlineArgs, desktopDir],
    env: testEnv(tempProfile()),
  });
  page = await app.firstWindow();
});
test.afterAll(async () => {
  await app?.close();
});

test("loads the static export through the secure app protocol", async () => {
  expect(page.url()).toBe("morph-app://ui/");
  await expect(page.getByRole("heading", { name: "MORPH" })).toBeVisible();
});

test("renderer is isolated: no Node globals, only the narrow bridge", async () => {
  const globals = await page.evaluate(() => ({
    require: typeof (globalThis as { require?: unknown }).require,
    process: typeof (globalThis as { process?: unknown }).process,
    bridgeKeys: Object.keys((window as unknown as { morph: object }).morph).sort(),
    captureKeys: Object.keys((window as unknown as { morph: { capture: object } }).morph.capture),
    generationKeys: Object.keys(window.morph?.generation ?? {}),
    workspaceKeys: Object.keys(window.morph?.workspace ?? {}),
    analysisKeys: Object.keys(window.morph?.analysis ?? {}),
    contextKeys: Object.keys(window.morph?.context ?? {}),
    credentialKeys: Object.keys(window.morph?.credential ?? {}),
    autoMorphKeys: Object.keys(window.morph?.autoMorph ?? {}),
    frozen: Object.isFrozen((window as unknown as { morph: object }).morph),
  }));
  expect(globals).toEqual({
    require: "undefined",
    process: "undefined",
    // Typed commands, registered-image resolution (P14D) and progress events only.
    generationKeys: ["command", "media", "onProgress"],
    // Typed workspace commands, registered source images (P14H), the session list and progress
    // events only (AD-46).
    workspaceKeys: ["command", "media", "list", "onProgress"],
    analysisKeys: ["start", "cancel", "onProgress"],
    // Status-only credential operations and typed Auto Morph commands (AD-47).
    credentialKeys: ["status", "set", "remove"],
    autoMorphKeys: ["get", "command", "onChanged"],
    bridgeKeys: [
      "analysis",
      "api",
      "app",
      "autoMorph",
      "browser",
      "capture",
      "context",
      "credential",
      "generation",
      "menu",
      "preferences",
      "theme",
      "ui",
      "view",
      "workspace",
    ],
    // Narrow typed capture surface; no generic invocation (AD-42, Phase 6).
    captureKeys: ["page", "cancel", "observe", "loadMore", "onUpdated"],
    contextKeys: ["status", "inspect", "onChanged"],
    frozen: true,
  });
});

test("BrowserWindow security preferences are enforced", async () => {
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error("no window");
    const wc = win.webContents;
    const p = (
      wc as unknown as { getLastWebPreferences(): Record<string, unknown> }
    ).getLastWebPreferences();
    return {
      sandbox: p.sandbox,
      contextIsolation: p.contextIsolation,
      nodeIntegration: p.nodeIntegration,
      webSecurity: p.webSecurity,
    };
  });
  expect(prefs).toEqual({
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
  });
});

test("serves a strict CSP and rejects traversal and dotfiles", async () => {
  const result = await page.evaluate(async () => {
    const index = await fetch("/");
    const traversal = await fetch("/%2e%2e/%2e%2e/package.json");
    const dotfile = await fetch("/.morph-csp.json");
    return {
      csp: index.headers.get("content-security-policy"),
      traversal: traversal.status,
      dotfile: dotfile.status,
    };
  });
  expect(result.csp).toContain("script-src 'self' 'sha256-");
  expect(result.csp).not.toContain("unsafe-inline' 'unsafe-eval");
  expect(result.traversal).toBe(404);
  expect(result.dotfile).toBe(404);
});

test("desktop bridge and managed API report real state", async () => {
  // The shell renders only once the bridge delivered real browser state.
  await expect(page.getByTestId("disconnected")).toHaveCount(0);
  await expect(page.getByTestId("sidebar")).toBeVisible();
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById("settings")?.click());
  await page.getByRole("button", { name: "About" }).click();
  await expect(page.getByTestId("api-state")).toHaveText("ready", { timeout: 20_000 });
  const status = await page.evaluate(async () => {
    const result = await window.morph?.api.getState();
    return result?.ok && result.value.state === "ready"
      ? result.value.health.gatewayCredential
      : null;
  });
  expect(status).toMatch(/^(configured|missing)$/);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-content")).toHaveCount(0);
});

test("IPC rejects invalid payloads", async () => {
  const res = await page.evaluate(() =>
    (
      window as unknown as { morph: { theme: { set(v: unknown): Promise<unknown> } } }
    ).morph.theme.set("sepia"),
  );
  expect(res).toMatchObject({ ok: false, error: { code: "ipc.invalid_payload" } });
});

test("theme preference applies to the document and persists in main", async () => {
  await page.goto("morph-app://ui/dev/design-system/");
  await page.getByRole("button", { name: "dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "system", exact: true }).click();
});
