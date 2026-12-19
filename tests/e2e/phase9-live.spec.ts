import { expect, test } from "@playwright/test";
import { captureWindow, inView, launch, snapshot, views } from "./helpers";
import { exerciseQueries, measureMorph } from "./morph-measure";

const targets = [
  [
    "wikipedia",
    "https://en.wikipedia.org/wiki/Web_browser",
    "Explore web browser functions and history.",
  ],
  [
    "github",
    "https://github.com/electron/electron",
    "Organize Electron repository files and desktop development resources.",
  ],
  [
    "news",
    "https://news.ycombinator.com/",
    "Explore stories, points and comments. Show whole story records with search, sorting, filtering and source inspection.",
  ],
] as const;

// One target and one user operation per separately authorized run. No retries or env-file writes.
test("P9 public single-tab generation and source fidelity", async () => {
  test.skip(
    process.env.MORPH_P9_BENCHMARK !== "consent-live",
    "Requires explicit public processing consent and a live allocation",
  );
  test.setTimeout(150000);
  const target = targets.find(([name]) => name === process.env.MORPH_P9_TARGET);
  if (!target || test.info().retry || test.info().repeatEachIndex)
    throw new Error("Select one approved target. Repeats are disabled.");
  const [name, url, objective] = target;
  const { app, page } = await launch(undefined, {}, "public");
  try {
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const state = await window.morph?.api.getState();
          if (!state?.ok || state.value.state !== "ready") return false;
          const { health } = state.value;
          return (
            health.generationPaused === false &&
            health.gatewayCredential === "configured" &&
            health.models.analysis === "google/gemini-3.6-flash-free" &&
            health.models.generation === "google/gemini-4-hydrogen-free"
          );
        }),
      )
      .toBe(true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await page.evaluate(() => window.morph?.theme.set("light"));
    const field = page.getByTestId("new-tab-input");
    await field.fill(url);
    await field.press("Enter");
    const source = async () =>
      (await snapshot(page)).tabs.find((tab) => tab.url === url && tab.lifecycle === "ready");
    await expect.poll(async () => !!(await source()), { timeout: 30000 }).toBe(true);
    const tab = await source();
    const nativeId = (await views(app)).attached[0]?.webContentsId;
    if (!tab || !nativeId) throw new Error("No live source");
    const originalTime = await inView<number>(app, "performance.timeOrigin");
    await page.waitForTimeout(1500);
    const capture = async (suffix: string) => {
      await page.waitForTimeout(350);
      await captureWindow(app, test.info().outputPath(`${name}-${suffix}.png`));
    };
    await capture("original");
    const mode = (label: string) => page.getByRole("button", { name: label, exact: true }).click();
    await mode("Morph");
    const surface = page.getByTestId("morph-view");
    await surface.getByRole("textbox", { name: "Objective", exact: true }).fill(objective);
    await surface.getByRole("checkbox").check();
    const finish = await measureMorph(page, tab.id);
    await surface.getByRole("button", { name: "Morph this page" }).click();
    await expect
      .poll(() => surface.getAttribute("data-state"), { timeout: 90000 })
      .toMatch(/^(completed|cancelled|stale|failed)$/);
    const state = await surface.getAttribute("data-state");
    if (state !== "completed") {
      // Only the shell's application-owned status text. Never emit the program or the pack.
      console.info(
        "Terminal state",
        state,
        await surface.locator(".mv-status").first().textContent(),
        JSON.stringify(await finish()),
      );
      await capture("failure");
      throw new Error("Live generation did not complete");
    }
    await expect(surface.locator(".mu-stack")).toBeVisible();
    await capture("light");
    const overflow = () =>
      surface.locator(".mv-scroll").evaluate((el) => el.scrollWidth > el.clientWidth);
    const desktopOverflow = await overflow();
    await page.evaluate(() => window.morph?.theme.set("dark"));
    await capture("dark");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(800, 560));
    await capture("narrow");
    const narrowOverflow = await overflow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await page.evaluate(() => window.morph?.theme.set("light"));
    await surface.locator(".mu-cite").first().click();
    await expect(surface.locator("aside article p")).toBeVisible();
    const report = await finish();
    console.info(name, JSON.stringify({ report, desktopOverflow, narrowOverflow }));
    await capture("source");
    await surface.getByLabel("Close sources").click();
    const checks = await exerciseQueries(surface, report.linked);
    console.info("Local controls", checks);
    await mode("Original");
    await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(nativeId);
    expect(await inView<number>(app, "performance.timeOrigin")).toBe(originalTime);
    await mode("Morph");
    await expect(surface).toHaveAttribute("data-state", "completed");
    await expect(surface.locator(".mu-stack")).toBeVisible();
    await surface.locator(".mu-cite").first().click();
    await surface.getByRole("button", { name: "View source", exact: true }).click();
    await expect
      .poll(
        async () => {
          const opened = (await views(app)).attached[0];
          return !!opened && opened.webContentsId !== nativeId && opened.url.split("#")[0] === url;
        },
        { timeout: 15000 },
      )
      .toBe(true);
    console.info("Original document, cached Morph and source navigation verified");
    expect(report.firstComponentMs).not.toBeNull();
    expect(report.completionMs).not.toBeNull();
    expect(report.metrics?.analysis.evidence).toBe("verified");
    expect(report.bindings).toBeGreaterThan(0);
    expect(report.matched).toBe(report.bindings);
    expect(report.pinned).toBe(true);
    expect(report.sourceMatches).toBe(true);
    expect(desktopOverflow || narrowOverflow).toBe(false);
    expect(Object.values(checks)).not.toContain(false);
  } finally {
    await app.close();
  }
});
