import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { captureWindow, chooseFocus, launch, snapshot, submitMorph } from "./helpers";

/**
 * P14D amendment acceptance through deterministic replay. The real application opens the real
 * English article; capture, context assembly, the Morph coordinator, main-side media retrieval,
 * strict validation and the official OpenUI Renderer all run for real. Only the plan and program
 * come from a local replay script (development builds only, MORPH_REPLAY_FILE) instead of the
 * Gateway, so no inference request can be made. The program is the genuine Neon output of the
 * Phase 14D live run with its evidence aliases expressed as passage anchors; the plan is a
 * labelled reconstruction. Screenshots are labelled REPLAY, never live.
 * Opt-in: MORPH_PUBLIC_COMPAT=1 (real public site). MORPH_VISUAL_AUDIT=1 writes screenshots.
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");
test.describe.configure({ mode: "serial" });

const url = "https://en.wikipedia.org/wiki/Photosynthesis";
const objective =
  "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.";
const fixture = resolve(import.meta.dirname, "../fixtures/replay/photosynthesis-neon.json");
const shots = resolve(import.meta.dirname, "../../docs/design/screenshots/p14d-replay");
const write = !!process.env.MORPH_VISUAL_AUDIT;

let app: ElectronApplication;
let page: Page;
const script = resolve(tmpdir(), `morph-replay-${process.pid}.json`);
const setScript = (patch: Record<string, unknown> = {}) =>
  writeFileSync(script, JSON.stringify({ ...JSON.parse(readFileSync(fixture, "utf8")), ...patch }));

test.beforeAll(async () => {
  setScript();
  if (write) mkdirSync(shots, { recursive: true });
  ({ app, page } = await launch(undefined, { MORPH_REPLAY_FILE: script }, "public"));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const state = await window.morph?.api.getState();
        return state?.ok && state.value.state === "ready" && !state.value.health.generationPaused;
      }),
    )
    .toBe(true);
  const opened = await page.evaluate(
    (input) => window.morph?.browser.execute({ type: "tab.create", input }),
    url,
  );
  expect(opened?.ok).toBe(true);
  await expect
    .poll(
      async () => {
        const s = await snapshot(page);
        const tab = s.tabs.find((t) => t.url === url);
        return tab?.lifecycle === "ready" && !tab.loading;
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  // The English benchmark article, never another language edition.
  const tab = (await snapshot(page)).tabs.find((t) => t.url === url);
  expect(new URL(tab?.url ?? "").hostname).toBe("en.wikipedia.org");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Morph", exact: true }).click();
});
test.afterAll(async () => {
  await app?.close();
});

const surface = () => page.getByTestId("morph-view");
const theme = async (t: "light" | "dark") => {
  await page.evaluate((x) => window.morph?.theme.set(x), t);
  await expect(page.locator("html")).toHaveAttribute("data-theme", t);
};
const shot = async (name: string) => {
  if (!write) return;
  await page.waitForTimeout(250);
  await captureWindow(app, resolve(shots, `replay-${name}.png`));
};
const startMorph = async (goal = objective) => {
  const view = surface();
  await chooseFocus(view, goal);
  await submitMorph(view);
};
const noHorizontalScroll = async () =>
  expect(
    await page
      .locator(".mv:not([hidden]) .mv-scroll")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);

test("skeleton loading, progressive rendering and source images", async () => {
  test.setTimeout(150_000);
  await theme("light");
  const view = surface();
  // First Morph ever: one calm notice, no form, and nothing is sent before the user acts.
  await expect(view.getByTestId("morph-disclosure")).toContainText("OpenUI Gateway");
  await expect(view.getByTestId("morph-continue")).toBeVisible();
  await expect(view).toHaveAttribute("data-state", "idle");
  await expect(view.getByTestId("morph-skeleton")).toHaveCount(0);
  await shot("0-first-notice-light");
  await startMorph();
  // The skeleton renders immediately; no pipeline dashboard, timer or capture metadata.
  await expect(view.getByTestId("morph-skeleton")).toBeVisible({ timeout: 3000 });
  await expect(view.locator(".mv-progress, .mv-elapsed, [data-testid='progress']")).toHaveCount(0);
  await expect(view).not.toContainText(/Generating interface|Composing the interface|s elapsed/);
  await expect(view.locator(".mv-head")).not.toContainText(/capture|excerpts/);
  // Compact cancellation sits beside the Original / Morph switch while busy.
  await expect(page.getByTestId("morph-stop")).toBeVisible();
  await expect(view).toHaveAttribute("data-state", /capturing|analyzing/);
  await shot("1-skeleton-light");
  await expect(view).toHaveAttribute("data-state", "generating", { timeout: 20_000 });
  await shot("2-skeleton-plan-light");
  await expect(view).toHaveAttribute("data-state", "streaming", { timeout: 20_000 });
  // Progressive replacement: validated components above, remaining placeholders below.
  await expect(view.locator(".mu-stack > *").first()).toBeVisible();
  await page.waitForTimeout(1200);
  await shot("3-streaming-light");
  await expect(view).toHaveAttribute("data-state", "completed", { timeout: 30_000 });
  await expect(view.getByTestId("morph-skeleton")).toHaveCount(0);
  await expect(page.getByTestId("morph-stop")).toHaveCount(0);
  // Source images: the lead illustration and the thylakoid diagram are real, not placeholders.
  await expect(view.locator(".mu-hero .mu-media img")).toBeVisible({ timeout: 15_000 });
  await expect(view.locator(".mu-mediatext .mu-media img")).toBeVisible({ timeout: 15_000 });
  await expect(view.locator(".mu-media[data-state='unavailable']")).toHaveCount(0);
  await view.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
  await noHorizontalScroll();
  await shot("4-result-light");
  // Refinement rests as one row; it opens with the disclosure visible and Escape closes it.
  await expect(view.getByTestId("refine-toggle")).toBeVisible();
  await expect(view.getByTestId("refine-composer")).toHaveCount(0);
  await view.getByTestId("refine-toggle").click();
  await expect(view.getByTestId("refine-composer")).toContainText("OpenUI Gateway");
  await expect(view.getByRole("textbox", { name: "Objective", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(view.getByTestId("refine-composer")).toHaveCount(0);
  await view
    .locator(".mu-mediatext")
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot("5-result-media-light");
  await view
    .locator(".mu-explorer")
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot("6-result-explorer-light");
  await theme("dark");
  await view.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
  await shot("7-result-dark");
  await view
    .locator(".mu-mediatext")
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot("8-result-media-dark");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 900));
  await page.waitForTimeout(400);
  await noHorizontalScroll();
  await view.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
  await shot("9-result-narrow-dark");
  await theme("light");
  await shot("10-result-narrow-light");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
});

test("a refinement keeps the result until it completes, and Escape restores it (P14G)", async () => {
  test.setTimeout(90_000);
  setScript({ analysisMs: 6000 });
  const view = surface();
  // A result on screen for a moment is remembered as this page's layout (structure only).
  await expect
    .poll(() => page.evaluate(() => !!localStorage.getItem("morph.layouts.v1")))
    .toBe(true);
  await theme("dark");
  // A different wording is a new request: an unchanged page with the same objective is reused.
  await startMorph(objective.toLowerCase());
  // Atomic refinement: the previous result stays on screen, announced, never a blank skeleton.
  await expect(view.getByTestId("refining")).toBeVisible({ timeout: 3000 });
  await expect(view.getByTestId("morph-skeleton")).toHaveCount(0);
  await expect(view.locator(".mu-hero").first()).toBeVisible();
  await shot("11-refining-dark");
  await page.keyboard.press("Escape");
  await expect(view.locator(".mv-status")).toContainText(
    "Refinement stopped. Your previous result is unchanged.",
    { timeout: 5000 },
  );
  await expect(view).toHaveAttribute("data-state", "completed");
  await expect(view.locator(".mv-failure")).toHaveCount(0);
  await expect(view.locator(".mu-hero").first()).toBeVisible();
  await shot("12-refinement-stopped-dark");
  setScript();
});

test("a failed refinement restores the previous result (P14G)", async () => {
  test.setTimeout(90_000);
  setScript({ fail: "Replay: the generated interface failed validation.", firstChunkMs: 1500 });
  const view = surface();
  await theme("light");
  await startMorph(`${objective} `.replace("Learn", "Explain"));
  await expect(view.locator(".mv-status")).toContainText(
    "The refinement could not be completed. Your previous result is unchanged.",
    { timeout: 20_000 },
  );
  await expect(view).toHaveAttribute("data-state", "completed");
  await expect(view.locator(".mu-hero").first()).toBeVisible();
  await shot("13-refinement-failed-light");
  setScript();
});

test("after the notice was acknowledged, Morph starts on a new document without asking", async () => {
  test.setTimeout(120_000);
  expect(
    await page.evaluate(async () => {
      const result = await window.morph?.preferences.get();
      return result?.ok && result.value.morph.disclosureAcknowledged;
    }),
  ).toBe(true);
  setScript({ analysisMs: 6000 });
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await page.evaluate((input) => window.morph?.browser.execute({ type: "tab.create", input }), url);
  await expect
    .poll(
      async () => {
        const s = await snapshot(page);
        const space = s.spaces.find((x) => x.id === s.activeSpaceId);
        const tab = s.tabs.find((t) => t.id === space?.activeTabId);
        return tab?.lifecycle === "ready" && !tab.loading;
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  const view = page.locator("[data-testid='morph-view']:not([hidden])");
  // No form and no notice: the skeleton appears and the request starts by itself.
  await expect(view.getByTestId("morph-skeleton")).toBeVisible({ timeout: 5000 });
  await expect(view.getByTestId("morph-continue")).toHaveCount(0);
  await expect(view).not.toHaveAttribute("data-state", "idle", { timeout: 10_000 });
  // Remembered geometry: the skeleton opens with the structure of this page's previous result.
  const kinds = await view
    .locator("[data-testid='morph-skeleton'] .mk-block")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-kind")));
  expect(kinds.length).toBeGreaterThan(3);
  expect(kinds[0]).toBe("hero-media");
  // With no previous result, stopping says plainly that nothing was built.
  await page.keyboard.press("Escape");
  await expect(view).toHaveAttribute("data-state", "cancelled", { timeout: 5000 });
  await expect(view.getByTestId("morph-skeleton")).toHaveCount(0);
  await expect(view.locator(".mv-failure")).toContainText("Morph stopped");
  await expect(view.locator(".mv-failure")).toContainText("No interface was built");
  await shot("14-cancelled-first-light");
  // A genuine failure with no previous result shows an actionable state, not a skeleton.
  setScript({ fail: "Replay: the generated interface failed validation.", firstChunkMs: 1500 });
  await view.getByRole("button", { name: "Try again" }).click();
  await expect(view).toHaveAttribute("data-state", "failed", { timeout: 20_000 });
  await expect(view.getByTestId("morph-skeleton")).toHaveCount(0);
  await expect(view.locator(".mv-failure")).toContainText("couldn’t finish");
  await expect(view.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(view.getByRole("button", { name: "Back to original" })).toBeVisible();
  await shot("15-failed-first-light");
  setScript();
});
