import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { _electron as electron, type ElectronApplication, expect, type Page, test } from "@playwright/test";
import {
  captureWindow,
  chooseFocus,
  desktopDir,
  keychainArgs,
  snapshot,
  submitMorph,
  tempProfile,
  testEnv,
} from "../../tests/e2e/helpers";

/**
 * Launch-film footage capture. Drives the real, built MORPH app on real public pages.
 * No Gateway request is possible: the only Morph result rendered here comes from the existing
 * P14G replay script (MORPH_REPLAY_FILE, development builds only), and the workspace composer is
 * filled but never submitted. Every still is a real window capture (captureWindow composites the
 * shell and the native website views at 2x). Rects are CSS pixels of the 1440x900 window.
 */
const out = resolve(import.meta.dirname, "../public/footage/capture");
const fixtures = resolve(import.meta.dirname, "../../tests/fixtures/replay");
const script = resolve(tmpdir(), `morph-film-${process.pid}.json`);
const rects: Record<string, { x: number; y: number; width: number; height: number }> = {};
const notes: Record<string, string> = {};

let app: ElectronApplication;
let page: Page;

async function openTab(url: string) {
  await page.evaluate((input) => window.morph?.browser.execute({ type: "tab.create", input }), url);
  await expect
    .poll(
      async () => {
        const tab = (await snapshot(page)).tabs.find((t) => t.url.startsWith(url.split("#")[0]));
        return tab?.lifecycle === "ready" && !tab.loading;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  await page.waitForTimeout(2500);
}

/** Full-length capture of the attached website view (CDP, beyond the viewport), capped. */
async function fullSite(name: string, cap = 7000) {
  const data = await app.evaluate(
    async ({ BrowserWindow, WebContentsView }, max) => {
      const win = BrowserWindow.getAllWindows()[0];
      const view = win?.contentView.children.find(
        (v): v is Electron.WebContentsView =>
          v instanceof WebContentsView && v.webContents.id !== win.webContents.id,
      );
      if (!view) throw new Error("no website view");
      const wc = view.webContents;
      // Capture only: render lazily-painted sections (content-visibility) so the full length paints.
      await wc.insertCSS("*{content-visibility:visible!important}");
      await wc.executeJavaScript("window.scrollTo(0,0)");
      wc.debugger.attach("1.3");
      try {
        const m = (await wc.debugger.sendCommand("Page.getLayoutMetrics")) as {
          cssContentSize: { width: number; height: number };
        };
        const width = view.getBounds().width;
        const height = Math.min(Math.ceil(m.cssContentSize.height), max);
        await wc.debugger.sendCommand("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 2,
          mobile: false,
        });
        await new Promise((r) => setTimeout(r, 1500));
        const shot = (await wc.debugger.sendCommand("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width, height, scale: 1 },
        })) as { data: string };
        await wc.debugger.sendCommand("Emulation.clearDeviceMetricsOverride");
        return shot.data;
      } finally {
        wc.debugger.detach();
      }
    },
    cap,
  );
  writeFileSync(resolve(out, `${name}.png`), Buffer.from(data, "base64"));
}

async function rectOf(name: string, locator: ReturnType<Page["locator"]>) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) rects[name] = box;
}

test.describe.configure({ mode: "serial" });
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");

test.beforeAll(async () => {
  mkdirSync(out, { recursive: true });
  copyFileSync(resolve(fixtures, "kyoto-plan.json"), script);
  app = await electron.launch({
    args: [...keychainArgs, desktopDir],
    env: testEnv(tempProfile(), { MORPH_REPLAY_FILE: script }),
  });
  page = await app.firstWindow();
  await expect(page.getByTestId("canvas")).toBeVisible();
  await app.evaluate(({ BrowserWindow, nativeTheme }) => {
    nativeTheme.themeSource = "light";
    BrowserWindow.getAllWindows()[0]?.setSize(1440, 900);
  });
  await page.waitForTimeout(800);
});
test.afterAll(async () => {
  writeFileSync(resolve(out, "capture.json"), JSON.stringify({ rects, notes }, null, 2));
  await app?.close();
});

test("kyoto original and planner interaction (replay)", async () => {
  test.setTimeout(240_000);
  await openTab("https://en.wikivoyage.org/wiki/Kyoto");
  await captureWindow(app, resolve(out, "kyoto-original.png"));
  await fullSite("kyoto-original-full");
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  const view = page.getByTestId("morph-view");
  await chooseFocus(
    view,
    "Help me organize a two-day visit using the information available on this page.",
  );
  await page.waitForTimeout(500);
  await captureWindow(app, resolve(out, "kyoto-plan-objective.png"));
  await submitMorph(view);
  const planner = view.locator(".mv-result .mu-planner");
  await expect(planner).toHaveCount(1, { timeout: 60_000 });
  await expect(view).toHaveAttribute("data-state", "completed", { timeout: 60_000 });
  await page.waitForTimeout(2000);
  await captureWindow(app, resolve(out, "kyoto-plan-top.png"));
  await planner.locator(".mu-plan-lane").first().scrollIntoViewIfNeeded();
  await view.locator(".mv-result").evaluate((el) => {
    let n: HTMLElement | null = el as HTMLElement;
    while (n && !(n.scrollHeight > n.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(n).overflowY)))
      n = n.parentElement;
    const lane = (el as HTMLElement).querySelector(".mu-planner");
    if (n && lane) n.scrollTop += lane.getBoundingClientRect().top - n.getBoundingClientRect().top - 40;
  });
  await page.waitForTimeout(800);
  const place = (item: string, day: string) =>
    planner.getByRole("group", { name: `Place ${item}` }).getByRole("radio", { name: day });
  const steps: [string, () => ReturnType<Page["locator"]>][] = [
    ["p1-kiyomizu-day1", () => place("Kiyomizu-dera", "Day 1")],
    ["p2-teramachi-day2", () => place("Teramachi Street", "Day 2")],
    ["p3-kinkaku-day1", () => place("Kinkaku-ji", "Day 1")],
    [
      "p4-kinkaku-up",
      () => planner.getByRole("region", { name: "Day 1" }).getByRole("button", { name: "Move Kinkaku-ji up" }),
    ],
  ];
  await captureWindow(app, resolve(out, "kyoto-plan-p0.png"));
  for (const [name, target] of steps) {
    await rectOf(name, target());
    // Re-capture the before state so the rect and the still agree after any scroll.
    await captureWindow(app, resolve(out, `kyoto-plan-${name}-before.png`));
    const t = target();
    if ((await t.getAttribute("type")) === "radio") await t.check();
    else await t.click();
    await page.waitForTimeout(900);
    await captureWindow(app, resolve(out, `kyoto-plan-${name}.png`));
  }
  notes.kyoto =
    "Planner interaction rendered by the real app from the P14G replay script kyoto-plan.json (a hand-written composition over the live page's passages). Not a model result.";
});

test("electron and tauri sources and the workspace composer", async () => {
  test.setTimeout(240_000);
  await openTab("https://www.electronjs.org/docs/latest/tutorial/process-model");
  await captureWindow(app, resolve(out, "electron-original.png"));
  await fullSite("electron-original-full", 6000);
  await openTab("https://v2.tauri.app/concept/process-model/");
  await captureWindow(app, resolve(out, "tauri-original.png"));
  await fullSite("tauri-original-full", 6000);
  await page.getByTestId("workspace-button").click();
  const composer = page.getByTestId("workspace-composer");
  await expect(composer).toBeVisible();
  await page.waitForTimeout(800);
  await captureWindow(app, resolve(out, "workspace-composer-0.png"));
  const boxes = composer.getByRole("checkbox");
  const labels = await boxes.evaluateAll((els) =>
    els.map((e) => (e.closest("label")?.textContent ?? e.getAttribute("aria-label") ?? "").trim()),
  );
  notes.composer = JSON.stringify(labels);
  let i = 0;
  for (const [index, label] of labels.entries()) {
    if (!/electron|tauri/i.test(label)) continue;
    const box = boxes.nth(index);
    if (await box.isDisabled()) continue;
    i += 1;
    await rectOf(`ws-select-${i}`, box);
    await box.check();
    await page.waitForTimeout(700);
    await captureWindow(app, resolve(out, `workspace-composer-${i}.png`));
  }
  const objective = composer.getByPlaceholder("Compare how these sources describe the same topic");
  await rectOf("ws-objective", objective);
  await objective.fill(
    "Compare the Electron and Tauri process models: main or core process, renderer or webview processes, isolation and inter-process communication.",
  );
  await page.waitForTimeout(600);
  await captureWindow(app, resolve(out, "workspace-composer-ready.png"));
  await rectOf("ws-create", composer.locator('button[type="submit"]'));
  // Never submitted: creating a workspace would request a generation.
  await composer.getByRole("button", { name: "Close workspace composer" }).click();
});

test("photosynthesis original", async () => {
  test.setTimeout(120_000);
  await openTab("https://en.wikipedia.org/wiki/Photosynthesis");
  await captureWindow(app, resolve(out, "photosynthesis-original.png"));
  await fullSite("photosynthesis-original-full", 6000);
});
