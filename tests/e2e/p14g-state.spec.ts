import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { chooseFocus, inView, launch, snapshot, submitMorph, views } from "./helpers";

/**
 * P14G acceptance for result state, in the real application on the real English article.
 * Capture, the page observer, persistence, the Morph coordinator and the renderer all run for
 * real; only the plan and program come from the local replay script (development builds only,
 * MORPH_REPLAY_FILE), so no inference request can be made. Every "request" counted here is a
 * replayed generation, which proves the absence of any new generation for switching, page
 * activity and theme changes.
 * Opt-in: MORPH_PUBLIC_COMPAT=1 (real public site).
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");
test.describe.configure({ mode: "serial" });

const url = "https://en.wikipedia.org/wiki/Photosynthesis";
const objective =
  "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.";
const fixture = resolve(import.meta.dirname, "../fixtures/replay/photosynthesis-neon.json");
const script = resolve(tmpdir(), `morph-p14g-${process.pid}.json`);
const fast = { analysisMs: 300, firstChunkMs: 300, chunkMs: 50, chunks: 8 };
const setScript = (patch: Record<string, unknown> = {}) =>
  writeFileSync(
    script,
    JSON.stringify({ ...JSON.parse(readFileSync(fixture, "utf8")), ...fast, ...patch }),
  );

let app: ElectronApplication;
let page: Page;
interface Seen {
  generationId: string;
  state: string;
  captureRevision: number;
  reused: boolean;
  message: string;
}
const seen = () => page.evaluate(() => (window as unknown as { p14g: Seen[] }).p14g);
/** Generations main actually started: each reaches "analyzing" exactly once. */
const generations = async () =>
  new Set((await seen()).filter((e) => e.state === "analyzing").map((e) => e.generationId)).size;
const surface = () => page.getByTestId("morph-view");
const mode = async (name: "Original" | "Morph") => {
  await page.getByRole("button", { name, exact: true }).click();
  await expect
    .poll(async () => (await views(app)).attached.length)
    .toBe(name === "Original" ? 1 : 0);
};

test.beforeAll(async () => {
  setScript();
  ({ app, page } = await launch(undefined, { MORPH_REPLAY_FILE: script }, "public"));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await page.evaluate(() => {
    const w = window as unknown as { p14g: Seen[] };
    w.p14g = [];
    window.morph?.generation.onProgress((e) =>
      w.p14g.push({
        generationId: e.generationId,
        state: e.state,
        captureRevision: e.captureRevision,
        reused: !!e.reused,
        message: e.message,
      }),
    );
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const state = await window.morph?.api.getState();
        return state?.ok && state.value.state === "ready" && !state.value.health.generationPaused;
      }),
    )
    .toBe(true);
  await page.evaluate((input) => window.morph?.browser.execute({ type: "tab.create", input }), url);
  await expect
    .poll(
      async () => {
        const tab = (await snapshot(page)).tabs.find((t) => t.url === url);
        return tab?.lifecycle === "ready" && !tab.loading;
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  await chooseFocus(surface(), objective);
  await submitMorph(surface());
  await expect(surface()).toHaveAttribute("data-state", "completed", { timeout: 60_000 });
});
test.afterAll(async () => {
  await app?.close();
});

test("ten Original/Morph switches with page activity keep the result without a request", async () => {
  test.setTimeout(120_000);
  const view = surface();
  const before = (await seen()).at(-1);
  expect(await generations()).toBe(1);
  const heading = await view.locator(".mu-hero h1, .mu h1").first().textContent();
  for (let n = 0; n < 10; n++) {
    await mode(n % 2 ? "Morph" : "Original");
    // Unrelated page activity while the original is shown: a new paragraph and a banner.
    if (n === 2 || n === 6)
      await inView(
        app,
        `(() => {
          const host = document.querySelector(".mw-parser-output") ?? document.body;
          const p = document.createElement("p");
          p.textContent = "P14G unrelated page activity ${n}: an appended note that no result cites.";
          host.append(p);
          document.body.insertAdjacentHTML("afterbegin", '<div class="p14g-banner">Banner ${n}</div>');
          return true;
        })()`,
      );
    if (n === 2 || n === 6) await page.waitForTimeout(2500);
  }
  await expect(view).toHaveAttribute("data-state", "completed");
  await expect(view.locator(".mv-failure")).toHaveCount(0);
  await expect(view).not.toContainText("The page changed");
  const events = await seen();
  const after = events.at(-1);
  // The page was captured again: the result was carried onto a newer revision, unchanged.
  expect(after?.generationId).toBe(before?.generationId);
  expect(after?.captureRevision ?? 0).toBeGreaterThan(before?.captureRevision ?? 0);
  expect(events.some((e) => e.state === "stale")).toBe(false);
  expect(await view.locator(".mu-hero h1, .mu h1").first().textContent()).toBe(heading);
  expect(await generations()).toBe(1);
});

test("theme changes cause no request and keep the result", async () => {
  for (const theme of ["dark", "light", "dark", "light"] as const) {
    await page.evaluate((t) => window.morph?.theme.set(t), theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  }
  await expect(surface()).toHaveAttribute("data-state", "completed");
  expect(await generations()).toBe(1);
});

test("a stopped refinement restores the previous result with its local state", async () => {
  test.setTimeout(90_000);
  const view = surface();
  const details = view.locator(".mu details").first();
  await details.evaluate((d) => {
    (d as HTMLDetailsElement).open = true;
  });
  const committed = (await seen()).at(-1)?.generationId;
  setScript({ analysisMs: 6000 });
  await chooseFocus(view, "Explain the stages of photosynthesis as a process");
  await submitMorph(view);
  // The previous result stays visible and the refinement is announced, never a blank canvas.
  await expect(view.getByTestId("refining")).toContainText("Your current result stays");
  await expect(view.locator(".mu-stack").first()).toBeVisible();
  await view.getByTestId("refining").getByRole("button", { name: "Stop" }).click();
  await expect(view.locator(".mv-status")).toContainText(
    "Refinement stopped. Your previous result is unchanged.",
  );
  await expect(view).toHaveAttribute("data-state", "completed");
  await expect(view.locator(".mv-failure")).toHaveCount(0);
  expect((await seen()).at(-1)?.generationId).toBe(committed);
  // Local interaction state survived: the disclosure the user opened is still open.
  expect(await details.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
});

test("a failed refinement restores the previous result", async () => {
  test.setTimeout(90_000);
  const view = surface();
  const committed = (await seen()).at(-1)?.generationId;
  setScript({ fail: "The replayed response failed validation." });
  await chooseFocus(view, "Compare the light-dependent and light-independent reactions");
  await submitMorph(view);
  await expect(view.locator(".mv-status")).toContainText(
    "The refinement could not be completed. Your previous result is unchanged.",
    { timeout: 30_000 },
  );
  await expect(view).toHaveAttribute("data-state", "completed");
  expect((await seen()).at(-1)?.generationId).toBe(committed);
  setScript();
});

test("a change to a cited passage still makes the result stale", async () => {
  test.setTimeout(60_000);
  const view = surface();
  const requests = await generations();
  await mode("Original");
  const edited = await inView<boolean>(
    app,
    `(() => {
      const p = [...document.querySelectorAll(".mw-parser-output p")].find((x) =>
        x.textContent.includes("takes place in four stages"));
      if (!p) return false;
      p.append(" P14G edited this cited passage.");
      return true;
    })()`,
  );
  expect(edited).toBe(true);
  await page.waitForTimeout(3000);
  await mode("Morph");
  await expect(view).toHaveAttribute("data-state", "stale", { timeout: 15_000 });
  await expect(view.locator(".mv-failure")).toContainText("The page changed");
  expect(await generations()).toBe(requests);
});
