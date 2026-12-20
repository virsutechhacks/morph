import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MorphEvent, WorkspaceEvent } from "@morph/contracts";
import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { captureNative, chooseFocus, launch, snapshot, submitMorph } from "./helpers";

/**
 * Phase 14H final live acceptance (AD-59). The real application, the approved promotional-free
 * models (Flash for analysis, Neon for generation) and the restart-safe P14H ledger: eight
 * claims, combined 86-93, the 94th attempt the protected reserve. One run per workflow, in order:
 *   compare. Wikipedia Jupiter and Saturn in a workspace (multi-tab comparison with images).
 *   ikea.    IKEA sofas, an objective where price, ranking and sampling matter.
 *   recipe.  An unfamiliar page the owner chose: a BBC Good Food recipe, left as served (its
 *            consent banner is neither accepted nor dismissed).
 * No variants, no retries, no cherry-picking. A workflow starts only while at least three claims
 * remain. Any authentication, billing, quota or promotion refusal halts the run. Opt-in:
 * MORPH_P14H_LIVE=1; MORPH_P14H_WORKFLOWS limits the workflows (comma-separated).
 */
test.skip(!process.env.MORPH_P14H_LIVE, "set MORPH_P14H_LIVE=1 for the authorized P14H run");
test.describe.configure({ mode: "serial" });

const JUPITER = "https://en.wikipedia.org/wiki/Jupiter";
const SATURN = "https://en.wikipedia.org/wiki/Saturn";
const IKEA = "https://www.ikea.com/us/en/cat/sofas-fu003/";
const RECIPE = "https://www.bbcgoodfood.com/recipes/easy-pancakes";
const COMPARE = "Compare Jupiter and Saturn: size, mass, composition, rings and moons.";
const SOFAS = "Help me compare these sofas by price and find the lowest-priced ones.";
const COOK = "Help me make these pancakes: ingredients, steps and tips.";
const NEON = "google/gemini-4-neon-free";
const FLASH = "google/gemini-3.6-flash-free";
const ALLOWANCE = 8;
const ledger = resolve(import.meta.dirname, "../../apps/api/.p14h-budget");
const out =
  process.env.MORPH_P14H_DRY_OUT ?? resolve(import.meta.dirname, "../../docs/design/showcase/p14h");
// Evidence dumps for factual review stay outside the repository.
const review = process.env.MORPH_P14H_REVIEW_DIR;
// A dry run replays a local script through the same harness code, with dispatch paused and no
// claim possible, so the harness is proven on the real pages before any claim is spent.
const dry = process.env.MORPH_P14H_DRY;
const only = process.env.MORPH_P14H_WORKFLOWS?.split(",").filter(Boolean);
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
    dry
      ? { MORPH_REPLAY_FILE: dry }
      : { MORPH_P14H_AUTHORIZED: "yes", MORPH_P14F_GENERATION_MODEL: NEON },
    "public",
  ));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await page.evaluate(() => window.morph?.theme.set("light"));
  // Preflight, before any claim: dispatch open, a configured key, ledger accounting, the models.
  if (dry) return;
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
 * Follows the generations started on a tab and waits for the last one to start, never an earlier
 * one: an automatic start that the typed objective supersedes ends as cancelled, and must not end
 * the wait (the P14H IKEA run lost its result that way). Each generation's events are kept apart.
 */
const listen = async (tabId: string) => {
  const handle = await page.evaluateHandle((id) => {
    const runs = new Map<string, MorphEvent>();
    const order: string[] = [];
    const stop = window.morph?.generation.onProgress((event) => {
      if (event.tabId !== id) return;
      const prior = runs.get(event.generationId);
      if (!prior) order.push(event.generationId);
      runs.set(event.generationId, prior ? { ...prior, ...event } : event);
    });
    const latest = () => runs.get(order.at(-1) ?? "");
    return {
      peek: () => `${order.length}:${latest()?.state ?? "none"}`,
      started: () => order.length,
      read: () => {
        stop?.();
        return latest();
      },
    };
  }, tabId);
  return {
    /** Call right after submitting: waits for a generation that started after the submit. */
    finished: async (before: number) => {
      await expect
        .poll(() => handle.evaluate((h) => h.started()), { timeout: 30_000 })
        .toBeGreaterThan(before);
      // The latest generation must stay the latest and reach a terminal state.
      await expect
        .poll(() => handle.evaluate((h) => h.peek()), { timeout: 300_000 })
        .toMatch(/^\d+:(completed|cancelled|stale|failed)$/);
    },
    started: () => handle.evaluate((h) => h.started()),
    read: () => handle.evaluate((h) => h.read()),
  };
};

async function record(
  slug: string,
  before: number,
  event: (MorphEvent | WorkspaceEvent) | undefined,
  workspace?: Locator,
) {
  const dir = resolve(out, slug);
  mkdirSync(dir, { recursive: true });
  const state = event?.state ?? "none";
  // A Morph result's root component varies (a Stack, a Collection...): read the result region.
  const result = workspace ? workspace.locator(".mu-stack").first() : view().locator(".mv-result");
  const text = state === "completed" ? await result.innerText() : "";
  const entry = {
    workflow: slug,
    origin: "live",
    batch: "AD-59",
    model: { analysis: FLASH, generation: NEON },
    finishedAt: new Date().toISOString(),
    claimsBefore: before,
    claimsUsed: claims() - before,
    state,
    message: state === "completed" ? undefined : event?.message,
    objective: event?.pack?.objective,
    task: event?.intent && "task" in event.intent ? event.intent.task : undefined,
    presentation: event?.intent?.presentation,
    metrics: event?.metrics,
    diagnostics: event?.diagnostics,
    records: event?.pack?.records.length,
    limitations: event?.pack?.limitations,
    components: {
      planner: await result.locator(".mu-planner").count(),
      explorer: await result.locator(".mu-explorer").count(),
      citations: await result.locator(".mu-cite").count(),
      images: await result.locator("img").count(),
      stats: await result.locator(".mu-stat").allInnerTexts(),
      tables: await result.locator("table").count(),
    },
    // Prices as shown: whole amounts with their currency, never typeset fragments.
    prices: text.match(/[$£€]\s?\d[\d,]*(?:\.\d{2})?/g)?.slice(0, 12) ?? [],
    fragments: text.match(/\b\d{2,4}\s{2,}\d{2}\b/g) ?? [],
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
  console.info(`[p14h-live] ${slug}: ${state}, ${entry.claimsUsed} claims, ${claims()}/8 used`);
  return { state, dir };
}
const ready = (workflow: string) => {
  test.skip(!!only && !only.includes(workflow), "not selected");
  test.skip(!!halted, `halted: ${halted}`);
  test.skip(stopped() || ALLOWANCE - claims() < 3, `insufficient claims (${claims()}/8 used)`);
};

/** Morph on one page: a fresh profile offers a focus, so nothing starts before the objective. */
async function morph(slug: string, url: string, objective: string) {
  const before = claims();
  const tab = await open(url);
  const done = await listen(tab.id);
  await page.getByRole("button", { name: "Morph", exact: true }).click();
  await chooseFocus(view(), objective);
  // Anything an automatic start began before the objective was typed is superseded by the submit.
  await page.waitForTimeout(500);
  const earlier = await done.started();
  await submitMorph(view());
  await done.finished(earlier);
  const event = await done.read();
  const { state, dir } = await record(slug, before, event);
  writeFileSync(
    resolve(dir, "generations.json"),
    `${JSON.stringify({ superseded: earlier, objective: event?.pack?.objective })}\n`,
  );
  if (state !== "completed") {
    await captureNative(app, resolve(dir, "failure.png"));
    return;
  }
  await page.waitForTimeout(2500);
  await view()
    .locator(".mv-scroll")
    .evaluate((el) => el.scrollTo(0, 0));
  await captureNative(app, resolve(dir, "morph.png"));
  // Ten Original/Morph switches with the real page attached spend no claim.
  const spent = claims();
  for (let i = 0; i < 10; i++) {
    await page.getByRole("button", { name: "Original", exact: true }).click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    await page.waitForTimeout(600);
  }
  const switched = { claims: claims() - spent, state: await view().getAttribute("data-state") };
  writeFileSync(resolve(dir, "switches.json"), `${JSON.stringify(switched)}\n`);
  expect(switched).toEqual({ claims: 0, state: "completed" });
}

test("live compare: Jupiter and Saturn in a workspace", async () => {
  test.setTimeout(420_000);
  ready("compare");
  const before = claims();
  const tabs = [await open(JUPITER), await open(SATURN)];
  const handle = await page.evaluateHandle(() => {
    let last: WorkspaceEvent | undefined;
    const stop = window.morph?.workspace.onProgress((event) => {
      last = { ...last, ...event } as WorkspaceEvent;
    });
    return {
      peek: () => last?.state ?? "none",
      read: () => {
        stop?.();
        return last;
      },
    };
  });
  await page.getByTestId("workspace-button").click();
  const composer = page.getByTestId("workspace-composer");
  await expect(composer).toBeVisible();
  for (const tab of tabs)
    await composer.locator(`li[data-tab-id="${tab.id}"]`).getByRole("checkbox").check();
  await composer.getByRole("textbox", { name: "Objective" }).fill(COMPARE);
  await composer.getByRole("textbox", { name: "Title" }).fill("Jupiter and Saturn");
  await composer.getByRole("checkbox", { name: /Send this objective/ }).check();
  await composer.getByRole("button", { name: "Create workspace" }).click();
  const ws = page.getByTestId("workspace-view");
  await expect(ws).toBeVisible();
  await expect
    .poll(() => handle.evaluate((h) => h.peek()), { timeout: 300_000 })
    .toMatch(/^(completed|cancelled|stale|failed)$/);
  const { state, dir } = await record(
    "compare-jupiter-saturn",
    before,
    await handle.evaluate((h) => h.read()),
    ws,
  );
  if (state !== "completed") {
    await captureNative(app, resolve(dir, "failure.png"));
    return;
  }
  await page.waitForTimeout(3000);
  await captureNative(app, resolve(dir, "workspace.png"));
  const headings = await ws.locator("th, .mu-separate h4, .mu-tabs button").allInnerTexts();
  writeFileSync(resolve(dir, "headings.json"), `${JSON.stringify(headings, null, 2)}\n`);
});

test("live ikea: sofas by price", async () => {
  test.setTimeout(420_000);
  ready("ikea");
  await morph("ikea-sofas", IKEA, SOFAS);
});

test("live recipe: an unfamiliar page the owner chose", async () => {
  test.setTimeout(420_000);
  ready("recipe");
  await morph("recipe-bbc-pancakes", RECIPE, COOK);
});
