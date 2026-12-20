import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { chooseFocus, launch, snapshot, submitMorph } from "./helpers";

/**
 * P14H critical state regressions F-J, in the real application on the real English article,
 * while a generation is running. Capture, the coordinator and the renderer run for real; only the
 * plan and program come from the local replay script (development builds only), so no inference
 * request can be made. Each generation main starts reaches "analyzing" exactly once, so counting
 * those proves there is no duplicate dispatch. A slow replayed analysis keeps a generation in
 * flight while the user switches tabs, repeats commands, changes theme, closes the tab or opens
 * the workspace composer.
 * Opt-in: MORPH_PUBLIC_COMPAT=1 (real public site).
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");
test.describe.configure({ mode: "serial" });

const url = "https://en.wikipedia.org/wiki/Photosynthesis";
const other = "https://en.wikipedia.org/wiki/Chlorophyll";
const objective =
  "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.";
const fixture = resolve(import.meta.dirname, "../fixtures/replay/state-generic.json");
const script = resolve(tmpdir(), `morph-p14h-${process.pid}.json`);
const setScript = (analysisMs: number) =>
  writeFileSync(
    script,
    JSON.stringify({
      ...JSON.parse(readFileSync(fixture, "utf8")),
      analysisMs,
      firstChunkMs: 300,
      chunkMs: 50,
      chunks: 8,
    }),
  );

let app: ElectronApplication;
let page: Page;
let first = "";
interface Seen {
  tabId: string;
  generationId: string;
  state: string;
  message: string;
}
const seen = () => page.evaluate(() => (window as unknown as { p14h: Seen[] }).p14h);
const started = async (tabId?: string) =>
  new Set(
    (await seen())
      .filter((e) => e.state === "analyzing" && (!tabId || e.tabId === tabId))
      .map((e) => e.generationId),
  ).size;
const surface = () => page.locator("[data-testid='morph-view']:not([hidden])");
const open = async (address: string) => {
  const before = new Set((await snapshot(page)).tabs.map((t) => t.id));
  await page.evaluate(
    (input) => window.morph?.browser.execute({ type: "tab.create", input }),
    address,
  );
  let id = "";
  await expect
    .poll(
      async () => {
        const tab = (await snapshot(page)).tabs.find((t) => !before.has(t.id));
        id = tab?.id ?? "";
        return tab?.lifecycle === "ready" && !tab.loading;
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  await page.waitForTimeout(1200);
  return id;
};
const select = (tabId: string) =>
  page.evaluate((id) => window.morph?.browser.execute({ type: "tab.select", tabId: id }), tabId);
/** Starts a new objective on the active tab and returns the generation main began analysing. */
const begin = async (text: string, tabId: string) => {
  const known = new Set((await seen()).map((e) => e.generationId));
  await chooseFocus(surface(), text);
  await submitMorph(surface());
  let id = "";
  await expect
    .poll(
      async () => {
        id =
          (await seen()).find(
            (e) => e.tabId === tabId && e.state === "analyzing" && !known.has(e.generationId),
          )?.generationId ?? "";
        return id;
      },
      { timeout: 15_000 },
    )
    .not.toBe("");
  return id;
};
/** The final state of one generation: its own, never a restored earlier result. */
const outcome = async (generationId: string) => {
  let last: Seen | undefined;
  await expect
    .poll(
      async () => {
        last = (await seen()).filter((e) => e.generationId === generationId).at(-1);
        return ["completed", "failed", "cancelled", "stale"].includes(last?.state ?? "");
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return `${last?.state}${last?.state === "completed" ? "" : `: ${last?.message}`}`;
};
// Distinct objectives: an identical one reuses the validated result instead of generating.
const again = (n: number) =>
  `${objective} ${["Explain the stages.", "Show the stages.", "Cover the stages in detail."][n] ?? ""}`.trim();

test.beforeAll(async () => {
  setScript(300);
  ({ app, page } = await launch(undefined, { MORPH_REPLAY_FILE: script }, "public"));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await page.evaluate(() => {
    const w = window as unknown as { p14h: Seen[] };
    w.p14h = [];
    window.morph?.generation.onProgress((e) =>
      w.p14h.push({
        tabId: e.tabId,
        generationId: e.generationId,
        state: e.state,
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
  first = await open(url);
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  await chooseFocus(surface(), objective);
  await submitMorph(surface());
  await expect(surface()).toHaveAttribute("data-state", "completed", { timeout: 60_000 });
});
test.afterAll(async () => {
  await app?.close();
});

test("F: switching to another tab during generation keeps each tab's own state", async () => {
  test.setTimeout(90_000);
  setScript(4000);
  const id = await begin(again(0), first);
  const second = await open(other);
  // The other tab opens in Original with no Morph state of its own.
  await expect(page.getByRole("button", { name: "Original", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await select(first);
  expect(await outcome(id)).toBe("completed");
  expect((await seen()).filter((e) => e.tabId === second)).toEqual([]);
  await page.evaluate(
    (tabId) => window.morph?.browser.execute({ type: "tab.close", tabId }),
    second,
  );
});

test("G: rapid repeated commands dispatch one generation", async () => {
  test.setTimeout(60_000);
  setScript(1500);
  const known = new Set((await seen()).map((e) => e.generationId));
  await chooseFocus(surface(), again(1));
  // Three activations in the same task, faster than any person can click.
  await surface()
    .getByRole("button", { name: /^(Morph|Refine)$/ })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
      button.click();
    });
  await expect(surface()).toHaveAttribute("data-state", "completed", { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const fresh = (await seen()).filter((e) => !known.has(e.generationId));
  const analysed = [
    ...new Set(fresh.filter((e) => e.state === "analyzing").map((e) => e.generationId)),
  ];
  // Superseded starts end while still capturing, before any request; one is analysed and completes.
  expect(analysed).toHaveLength(1);
  expect(await outcome(analysed[0] ?? "")).toBe("completed");
  for (const e of fresh.filter((x) => x.generationId !== analysed[0]))
    expect(["capturing", "cancelled"]).toContain(e.state);
});

test("H: theme changes during generation neither cancel nor repeat it", async () => {
  test.setTimeout(60_000);
  setScript(2500);
  const before = await started(first);
  const id = await begin(again(2), first);
  for (const theme of ["dark", "light", "dark", "light"] as const) {
    await page.evaluate((t) => window.morph?.theme.set(t), theme);
    await page.waitForTimeout(150);
  }
  expect(await outcome(id)).toBe("completed");
  expect(await started(first)).toBe(before + 1);
});

test("I: closing a tab during generation ends that generation only", async () => {
  test.setTimeout(90_000);
  setScript(5000);
  const third = await open(url);
  // The notice was acknowledged, so Morph starts by itself on this new document.
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  await expect.poll(() => started(third), { timeout: 15_000 }).toBe(1);
  await page.evaluate(
    (tabId) => window.morph?.browser.execute({ type: "tab.close", tabId }),
    third,
  );
  await page.waitForTimeout(7000);
  // The closed tab's generation never completes, and nothing was started again.
  const events = (await seen()).filter((e) => e.tabId === third);
  expect(events.some((e) => e.state === "completed")).toBe(false);
  expect(await started(third)).toBe(1);
  // The first tab keeps its result.
  await select(first);
  await expect(surface()).toHaveAttribute("data-state", "completed");
});

test("J: opening the workspace composer during generation leaves the generation alone", async () => {
  test.setTimeout(60_000);
  setScript(3000);
  const before = await started(first);
  const id = await begin(again(0), first);
  await page.getByTestId("workspace-button").click();
  const composer = page.getByTestId("workspace-composer");
  await expect(composer).toBeVisible();
  await composer.getByRole("button", { name: "Close workspace composer" }).click();
  expect(await outcome(id)).toBe("completed");
  expect(await started(first)).toBe(before + 1);
});
