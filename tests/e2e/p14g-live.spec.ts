import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MorphEvent } from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { captureNative, chooseFocus, launch, snapshot, submitMorph } from "./helpers";

/**
 * Phase 14G live verification (AD-57). The real application, the approved promotional-free
 * models (Flash for analysis, Neon for generation) and the restart-safe P14G ledger: eight
 * claims, combined 79-86, the 87th attempt the protected reserve. One run per workflow, in order:
 *   A. Wikivoyage Kyoto, objective "understand" (fresh profile, objective typed before any start).
 *   B. The same page, objective "plan", started from A's result (exercises atomic refinement).
 *   C. IKEA sofas, the default automatic start.
 * No variants, no retries, no cherry-picking. A workflow starts only while at least three claims
 * remain (an analysis, its one repair and a generation). Any authentication, billing, quota or
 * promotion refusal halts the run. Opt-in: MORPH_P14G_LIVE=1; MORPH_P14G_WORKFLOWS limits the
 * workflows (comma-separated: a, b, c). Run alone, B opens the page itself on a fresh profile.
 */
test.skip(!process.env.MORPH_P14G_LIVE, "set MORPH_P14G_LIVE=1 for the authorized P14G run");
test.describe.configure({ mode: "serial" });

const KYOTO = "https://en.wikivoyage.org/wiki/Kyoto";
const IKEA = "https://www.ikea.com/us/en/cat/sofas-fu003/";
const UNDERSTAND =
  "Help me understand Kyoto's districts, attractions and important cultural sites.";
const PLAN = "Help me organize a two-day visit using the information available on this page.";
const NEON = "google/gemini-4-neon-free";
const FLASH = "google/gemini-3.6-flash-free";
const ALLOWANCE = 8;
const ledger = resolve(import.meta.dirname, "../../apps/api/.p14g-budget");
const out = resolve(import.meta.dirname, "../../docs/design/showcase/p14g");
// Evidence dumps for factual review stay outside the repository.
const review = process.env.MORPH_P14G_REVIEW_DIR;
const only = process.env.MORPH_P14G_WORKFLOWS?.split(",").filter(Boolean);
const claims = () => readdirSync(ledger).filter((n) => n !== "stop").length;
const stopped = () => readdirSync(ledger).includes("stop");
// Unsupported scheduling claims the page never makes: clock times, durations, distances.
const SCHEDULE =
  /\b\d{1,2}(:\d{2})?\s?(am|pm)\b|\b\d+\s?(minutes?|mins?|hours?|hrs?|km|kilomet(er|re)s?|miles?)\b|\bopens? at\b|\bcloses? at\b/i;

let app: ElectronApplication;
let page: Page;
let halted: string | null = null;
const view = () => page.locator("[data-testid='morph-view']:not([hidden])");

test.beforeAll(async () => {
  mkdirSync(out, { recursive: true });
  ({ app, page } = await launch(
    undefined,
    { MORPH_P14G_AUTHORIZED: "yes", MORPH_P14F_GENERATION_MODEL: NEON },
    "public",
  ));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await page.evaluate(() => window.morph?.theme.set("light"));
  // Preflight, before any claim: dispatch open, a configured key, ledger accounting, the models.
  await expect
    .poll(
      () =>
        page.evaluate(
          async ({ neon, flash }) => {
            const state = await window.morph?.api.getState();
            if (!state?.ok || state.value.state !== "ready") return "not ready";
            const h = state.value.health;
            return h.generationPaused === false &&
              h.gatewayCredential === "configured" &&
              h.accounting === "ledger" &&
              h.models.analysis === flash &&
              h.models.generation === neon
              ? "ok"
              : JSON.stringify({ ...h, version: undefined });
          },
          { neon: NEON, flash: FLASH },
        ),
      { timeout: 30_000 },
    )
    .toBe("ok");
});
test.afterAll(async () => {
  await app?.close();
});

const active = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const open = async (url: string) => {
  await page.evaluate((input) => window.morph?.browser.execute({ type: "tab.create", input }), url);
  await expect
    .poll(async () => ((t) => t?.lifecycle === "ready" && !t.loading)(await active()), {
      timeout: 60_000,
    })
    .toBe(true);
  await page.waitForTimeout(2500);
  const tab = await active();
  if (!tab) throw new Error(`${url} did not load`);
  return tab;
};
/**
 * Follows the next generation started on a tab. The wait reads that generation's own events,
 * never the view's state, which still shows the previous result while a new objective runs.
 */
const listen = async (tabId: string) => {
  const handle = await page.evaluateHandle((id) => {
    let last: MorphEvent | undefined;
    let stop: (() => void) | undefined;
    stop = window.morph?.generation.onProgress((event) => {
      if (event.tabId !== id) return;
      if (last && last.generationId !== event.generationId) last = undefined;
      last = last ? { ...last, ...event } : event;
    });
    return {
      peek: () => last?.state ?? "none",
      read: () => {
        stop?.();
        return last;
      },
    };
  }, tabId);
  return {
    finished: () =>
      expect
        .poll(() => handle.evaluate((h) => h.peek()), { timeout: 240_000 })
        .toMatch(/^(completed|cancelled|stale|failed)$/),
    read: () => handle.evaluate((h) => h.read()),
  };
};

async function record(slug: string, before: number, event: MorphEvent | undefined) {
  const dir = resolve(out, slug);
  mkdirSync(dir, { recursive: true });
  const state = event?.state ?? "none";
  const result = view().locator(".mv-result");
  const text = state === "completed" ? await result.innerText() : "";
  const entry = {
    workflow: slug,
    origin: "live",
    batch: "AD-57",
    model: { analysis: FLASH, generation: NEON },
    finishedAt: new Date().toISOString(),
    claimsBefore: before,
    claimsUsed: claims() - before,
    state,
    message: state === "completed" ? undefined : event?.message,
    objective: event?.pack?.objective,
    task: event?.intent?.task,
    presentation: event?.intent?.presentation,
    metrics: event?.metrics,
    diagnostics: event?.diagnostics,
    records: event?.pack?.records.length,
    limitations: event?.pack?.limitations,
    components: {
      planner: await result.locator(".mu-planner").count(),
      explorer: await result.locator(".mu-explorer").count(),
      citations: await result.locator(".mu-cite").count(),
      images: await result.locator(".mu-media img").count(),
    },
    scheduleClaims: text.match(SCHEDULE)?.[0] ?? null,
    program: event?.program,
  };
  writeFileSync(resolve(dir, "record.json"), `${JSON.stringify(entry, null, 2)}\n`);
  if (review && event?.pack)
    writeFileSync(
      resolve(review, `${slug}-pack.json`),
      JSON.stringify(
        event.pack.records.map((r, i) => ({
          alias: `e${i + 1}`,
          kind: r.kind,
          text: r.text,
          fields: r.fields.map((f) => `${f.label}: ${f.text}`),
        })),
        null,
        2,
      ),
    );
  if (state !== "completed") {
    const code = JSON.stringify(event?.diagnostics ?? []) + (event?.message ?? "");
    if (stopped() || /auth|quota|billing|credit|promotion|payment|rate.?limit/i.test(code))
      halted = `${slug}: provider refusal`;
  }
  console.info(`[p14g-live] ${slug}: ${state}, ${entry.claimsUsed} claims, ${claims()}/8 used`);
  return { state, dir };
}
const ready = (workflow: string) => {
  test.skip(!!only && !only.includes(workflow), "not selected");
  test.skip(!!halted, `halted: ${halted}`);
  test.skip(stopped() || ALLOWANCE - claims() < 3, `insufficient claims (${claims()}/8 used)`);
};

let kyoto = "";

test("live A: Kyoto, understand districts and sites", async () => {
  test.setTimeout(360_000);
  ready("a");
  const before = claims();
  const tab = await open(KYOTO);
  kyoto = tab.id;
  const done = await listen(tab.id);
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  // Fresh profile: the notice offers a focus, so nothing starts before the objective is typed.
  await chooseFocus(view(), UNDERSTAND);
  await submitMorph(view());
  await done.finished();
  const { state, dir } = await record("a-kyoto-understand", before, await done.read());
  if (state !== "completed") {
    await captureNative(app, resolve(dir, "failure.png"));
    return;
  }
  await page.waitForTimeout(2500);
  await view()
    .locator(".mv-scroll")
    .evaluate((el) => el.scrollTo(0, 0));
  await captureNative(app, resolve(dir, "morph.png"));
  // P0, live: ten Original/Morph switches with the real page attached spend no claim.
  const spent = claims();
  for (let i = 0; i < 10; i++) {
    await page.getByRole("button", { name: "Original", exact: true }).click();
    await page.waitForTimeout(700);
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    await page.waitForTimeout(700);
  }
  const switched = { claims: claims() - spent, state: await view().getAttribute("data-state") };
  writeFileSync(resolve(dir, "switches.json"), `${JSON.stringify(switched)}\n`);
  expect(switched).toEqual({ claims: 0, state: "completed" });
});

test("live B: Kyoto, organize a two-day visit", async () => {
  test.setTimeout(360_000);
  ready("b");
  const before = claims();
  if (!kyoto) kyoto = (await open(KYOTO)).id;
  await page.evaluate(
    (id) => window.morph?.browser.execute({ type: "tab.select", tabId: id }),
    kyoto,
  );
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  const done = await listen(kyoto);
  const kept = (await view().getAttribute("data-state")) === "completed";
  await chooseFocus(view(), PLAN);
  await submitMorph(view());
  // Atomic refinement, live: while the new objective runs, A's result stays on screen.
  const refining = kept
    ? await view()
        .getByTestId("refining")
        .isVisible({ timeout: 5000 })
        .catch(() => false)
    : null;
  await done.finished();
  const { state, dir } = await record("b-kyoto-plan", before, await done.read());
  writeFileSync(resolve(dir, "refinement.json"), `${JSON.stringify({ kept, refining })}\n`);
  if (state !== "completed") {
    await captureNative(app, resolve(dir, "failure.png"));
    return;
  }
  await page.waitForTimeout(2500);
  await view()
    .locator(".mv-scroll")
    .evaluate((el) => el.scrollTo(0, 0));
  await captureNative(app, resolve(dir, "morph.png"));
});

test("live C: IKEA sofas, browse and compare", async () => {
  test.setTimeout(360_000);
  ready("c");
  const before = claims();
  const tab = await open(IKEA);
  const done = await listen(tab.id);
  // The notice was acknowledged in A, so Morph starts by itself with the page's default objective.
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  await done.finished();
  const { state, dir } = await record("c-ikea", before, await done.read());
  if (state !== "completed") {
    await captureNative(app, resolve(dir, "failure.png"));
    return;
  }
  await page.waitForTimeout(3000);
  const result = view().locator(".mv-result");
  const prices = await result.innerText().then((t) => t.match(/\$\d[\d,]*(\.\d{2})?/g) ?? []);
  const scope = await result.locator(".mu-scope, .mu-count").allInnerTexts();
  writeFileSync(resolve(dir, "prices.json"), `${JSON.stringify({ prices, scope }, null, 2)}\n`);
  await view()
    .locator(".mv-scroll")
    .evaluate((el) => el.scrollTo(0, 0));
  await captureNative(app, resolve(dir, "morph.png"));
});
