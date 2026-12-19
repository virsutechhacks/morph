import { expect, test } from "@playwright/test";
import { captureWindow, launch, snapshot, views } from "./helpers";
import { measureMorph } from "./morph-measure";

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
  ["news", "https://news.ycombinator.com/", "Explore stories by points and comments."],
] as const;

// One target and one user operation per separately authorized run. No retries or env-file writes.
test("P9 public single-tab generation and source fidelity", async () => {
  test.skip(
    process.env.MORPH_P9_BENCHMARK !== "consent-live",
    "Live verification is paused pending owner approval",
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
    const field = page.getByTestId("new-tab-input");
    await field.fill(url);
    await field.press("Enter");
    const source = async () =>
      (await snapshot(page)).tabs.find((tab) => tab.url === url && tab.lifecycle === "ready");
    await expect.poll(async () => !!(await source()), { timeout: 30000 }).toBe(true);
    const tab = await source();
    const nativeId = (await views(app)).attached[0]?.webContentsId;
    if (!tab || !nativeId) throw new Error("No live source");
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    const surface = page.getByTestId("morph-view");
    await surface.getByLabel("Objective").fill(objective);
    await surface.getByRole("checkbox").check();
    const finish = await measureMorph(page, tab.id);
    await surface.getByRole("button", { name: "Morph this page" }).click();
    await expect
      .poll(() => surface.getAttribute("data-state"), { timeout: 90000 })
      .toMatch(/^(completed|cancelled|stale|failed)$/);
    expect(await surface.getAttribute("data-state")).toBe("completed");
    await expect(surface.locator(".mu-stack")).toBeVisible();
    await captureWindow(app, test.info().outputPath(`${name}-morph.png`));
    await surface.locator(".mu-cite").first().click();
    await expect(surface.locator("aside article p")).toBeVisible();
    const report = await finish();
    console.info(name, report);
    expect(report.firstComponentMs).not.toBeNull();
    expect(report.completionMs).not.toBeNull();
    expect(report.metrics?.analysis.evidence).toBe("verified");
    expect(report.bindings).toBeGreaterThan(0);
    expect(report.matched).toBe(report.bindings);
    expect(report.sourceMatches).toBe(true);
    await page.getByRole("button", { name: "Original", exact: true }).click();
    await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(nativeId);
    await captureWindow(app, test.info().outputPath(`${name}-original.png`));
  } finally {
    await app.close();
  }
});
