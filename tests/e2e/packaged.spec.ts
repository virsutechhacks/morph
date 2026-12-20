import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { keychainArgs, offlineArgs, tempProfile, views } from "./helpers";

// Packaged smoke test: runs only after `pnpm package:dir` (unsigned macOS arm64 build).
const executablePath = resolve(
  process.env.MORPH_VERIFIED_APP ??
    resolve(import.meta.dirname, "../../apps/desktop/release/mac-arm64/MORPH.app"),
  "Contents/MacOS/MORPH",
);

test.skip(!existsSync(executablePath), "packaged build not present; run pnpm package:dir");

test("packaged app serves the static export with no Next server and starts the managed API", async () => {
  // Packaged builds ignore MORPH_USER_DATA_DIR by design; Chromium's standard switch isolates
  // the profile instead, so the test never touches the real MORPH profile (AD-41).
  const profile = realpathSync(tempProfile());
  const app = await electron.launch({
    executablePath,
    args: [...keychainArgs, ...offlineArgs, `--user-data-dir=${profile}`],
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
    for (const theme of ["dark", "light"] as const) {
      await page.evaluate((t) => window.morph?.theme.set(t), theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    }
    await page.getByTestId("workspace-button").click();
    await expect(page.getByTestId("workspace-composer")).toBeVisible();
    await page.getByRole("button", { name: "Close workspace composer", exact: true }).click();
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
      await expect(page.getByTestId("morph-view")).toContainText(
        "Morph isn't set up in this build",
      );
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

// AD-47: a packaged build uses only the key its user saved, through the managed local API. The
// fake key is never submitted to Morph, so no request can reach the Gateway with it.
test("packaged app accepts, keeps across restarts and removes a user-configured key", async () => {
  const profile = realpathSync(tempProfile());
  const fakeKey = "test-key-not-a-real-credential-0002";
  const start = async () => {
    const app = await electron.launch({
      executablePath,
      args: [...keychainArgs, ...offlineArgs, `--user-data-dir=${profile}`],
    });
    const page = await app.firstWindow();
    await expect(page.getByTestId("sidebar")).toBeVisible();
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()?.getMenuItemById("settings")?.click(),
    );
    await page.getByRole("button", { name: "API connection" }).click();
    return { app, page };
  };
  const health = (page: import("@playwright/test").Page) =>
    page.evaluate(async () => {
      const state = await window.morph?.api.getState();
      return state?.ok && state.value.state === "ready" ? state.value.health : null;
    });
  let { app, page } = await start();
  try {
    await expect.poll(async () => (await health(page))?.gatewayCredential).toBe("missing");
    await expect(page.getByTestId("credential-state")).toContainText("No key configured");
    await page.getByPlaceholder("Paste your key").fill(fakeKey);
    await page.getByRole("button", { name: "Save key" }).click();
    await expect(page.getByTestId("credential-stored")).toHaveText(
      "Saved, encrypted with the system keychain",
    );
    await expect
      .poll(async () => health(page))
      .toMatchObject({ gatewayCredential: "configured", credentialSource: "secure-storage" });
    await expect(page.getByTestId("credential-state")).toContainText(
      "Connected · Your key, from secure storage",
    );
    expect(await page.content()).not.toContain(fakeKey);
  } finally {
    await app.close();
  }
  // A restart decrypts the saved key and hands it to the new API process.
  ({ app, page } = await start());
  try {
    await expect
      .poll(async () => health(page))
      .toMatchObject({ gatewayCredential: "configured", credentialSource: "secure-storage" });
    await page.getByRole("button", { name: "Remove key" }).click();
    await expect(page.getByTestId("credential-stored")).toHaveText("None");
    await expect.poll(async () => (await health(page))?.gatewayCredential).toBe("missing");
  } finally {
    await app.close();
  }
});

// AD-49: an operator benchmark ledger makes the packaged API count requests in the restart-safe
// ledger. A missing ledger directory or a symbolic link is ignored, and health says so before any
// request could be spent. No Morph is started here, so nothing can reach the Gateway.
test("packaged benchmark accounting uses a valid operator ledger and reports it", async () => {
  const root = realpathSync(tempProfile());
  const accounting = async (ledger: string | null) => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
    if (ledger) env.MORPH_BENCHMARK_LEDGER = ledger;
    else delete env.MORPH_BENCHMARK_LEDGER;
    const app = await electron.launch({
      executablePath,
      args: [...keychainArgs, ...offlineArgs, `--user-data-dir=${realpathSync(tempProfile())}`],
      env,
    });
    try {
      const page = await app.firstWindow();
      await expect(page.getByTestId("sidebar")).toBeVisible();
      let health: {
        accounting?: string | undefined;
        generationPaused?: boolean | undefined;
      } | null = null;
      await expect
        .poll(async () => {
          health = await page.evaluate(async () => {
            const state = await window.morph?.api.getState();
            return state?.ok && state.value.state === "ready" ? state.value.health : null;
          });
          return health?.accounting;
        })
        .toBeDefined();
      return health;
    } finally {
      await app.close();
    }
  };
  expect(await accounting(null)).toMatchObject({ accounting: "session" });
  // A root without a P14 ledger directory is not a ledger.
  expect(await accounting(root)).toMatchObject({ accounting: "session" });
  mkdirSync(join(root, ".p14-budget"));
  expect(await accounting(root)).toMatchObject({ accounting: "ledger", generationPaused: false });
  const link = `${root}-link`;
  symlinkSync(root, link);
  expect(await accounting(link)).toMatchObject({ accounting: "session" });
  expect(await accounting("relative/ledger")).toMatchObject({ accounting: "session" });
  // Nothing was claimed by launching.
  expect(readdirSync(join(root, ".p14-budget"))).toEqual([]);
});

// AD-26: the package carries no development environment, ledger, diagnostics, workspace
// sources or key-shaped token. Linked workspace packages are copied whole unless excluded, which
// once bundled apps/api/.env.local; this guards the exclusions in electron-builder.yml.
test("the packaged application bundles no credentials, ledgers or diagnostics", () => {
  const resources = resolve(executablePath, "../../Resources");
  const names: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      names.push(name);
      if (statSync(path).isDirectory() && !path.endsWith(".lproj")) walk(path);
    }
  };
  walk(resources);
  const forbidden = /^\.env|-budget$|^\.planning-diagnostics$|^rejections\.jsonl$/;
  expect(names.filter((n) => forbidden.test(n))).toEqual([]);
  for (const name of readdirSync(resources).filter((n) => n.endsWith(".asar"))) {
    // The archive header lists every entry name as a JSON key.
    const archive = readFileSync(join(resources, name)).toString("latin1");
    const entries = [
      ...archive.matchAll(/"([^"/\\]{1,80})":\{"(?:files|size|offset|link|unpacked)/g),
    ].map((m) => m[1] ?? "");
    expect(entries.length).toBeGreaterThan(100);
    expect(entries.filter((n) => forbidden.test(n))).toEqual([]);
    // A key-shaped token: the Gateway prefix followed by key characters. Never printed.
    expect(/sk-th-[A-Za-z0-9_-]{16,}/.test(archive)).toBe(false);
  }
});
