import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MorphEvent } from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { captureNative, launch, snapshot, views } from "./helpers";
import { measureMorph } from "./morph-measure";

/**
 * Phase 14F live benchmark (AD-53), reused for the AD-54 corrections: with MORPH_P14F_CORRECTIONS=1
 * it spends the nine-claim correction ledger and writes to docs/design/showcase/<site>/corrected/,
 * leaving the earlier results untouched. "original-dark" is captured only when the website itself
 * renders dark under the dark appearance (measured from the page's own pixels); websites are never
 * restyled.
 *
 * Phase 14F live benchmark (AD-53). The real application opens each eligible public page and runs
 * the default Morph experience: an automatic start whose objective main derives from the captured
 * page type. Analysis is Flash 3.6 free and generation is fixed to Neon free. Every dispatch spends
 * a claim from the restart-safe P14F ledger (22 claims, ceiling 65, reserve untouched). One run
 * per site: no variants, no retries, no cherry-picking. A site starts only while at least two
 * claims remain, and any authentication, billing, quota or promotion refusal stops the run.
 * Screenshots are native windows written to docs/design/showcase/<site>/ with a record.json.
 * Opt-in: MORPH_P14F_LIVE=1; MORPH_P14F_SITES limits the sites (comma-separated slugs).
 */
test.skip(!process.env.MORPH_P14F_LIVE, "set MORPH_P14F_LIVE=1 for the authorized P14F benchmark");
test.describe.configure({ mode: "serial" });

const sites = [
  { slug: "wikipedia", name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Pluto" },
  { slug: "travel", name: "Wikivoyage", url: "https://en.wikivoyage.org/wiki/Kyoto" },
  { slug: "movies", name: "TMDB", url: "https://www.themoviedb.org/movie" },
  { slug: "products", name: "IKEA", url: "https://www.ikea.com/us/en/cat/sofas-fu003/" },
  { slug: "hacker-news", name: "Hacker News", url: "https://news.ycombinator.com/" },
  { slug: "github", name: "GitHub", url: "https://github.com/electron/electron/issues" },
  {
    slug: "mdn",
    name: "MDN",
    url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map",
  },
  { slug: "arxiv", name: "arXiv", url: "https://arxiv.org/abs/1706.03762" },
  { slug: "reddit", name: "Reddit", url: "https://www.reddit.com/r/programming/top/?t=year" },
];
// "1": the AD-54 correction ledger; "2": the AD-55 rerun ledger (same corrected/ captures).
const corrections =
  process.env.MORPH_P14F_CORRECTIONS === "1" || process.env.MORPH_P14F_CORRECTIONS === "2";
const rerun = process.env.MORPH_P14F_CORRECTIONS === "2";
const only = process.env.MORPH_P14F_SITES?.split(",").filter(Boolean);
// Sites run in the order requested.
const chosen = only ? only.flatMap((slug) => sites.filter((s) => s.slug === slug)) : sites;
const showcase = resolve(import.meta.dirname, "../../docs/design/showcase");
const ledger = resolve(
  import.meta.dirname,
  rerun
    ? "../../apps/api/.p14fr-budget"
    : corrections
      ? "../../apps/api/.p14fc-budget"
      : "../../apps/api/.p14f-budget",
);
const allowance = rerun ? 7 : corrections ? 9 : 22;
// Evidence dumps for factual review stay outside the repository and test-results (P14D lesson).
const review = process.env.MORPH_P14F_REVIEW_DIR;
const NEON = "google/gemini-4-neon-free";
const FLASH = "google/gemini-3.6-flash-free";
const claims = () => readdirSync(ledger).filter((n) => n !== "stop").length;
const stopped = () => readdirSync(ledger).includes("stop");

let app: ElectronApplication;
let page: Page;
let halted: string | null = null;

test.beforeAll(async () => {
  ({ app, page } = await launch(
    undefined,
    rerun
      ? { MORPH_P14FR_AUTHORIZED: "yes", MORPH_P14F_GENERATION_MODEL: NEON }
      : corrections
        ? { MORPH_P14FC_AUTHORIZED: "yes", MORPH_P14F_GENERATION_MODEL: NEON }
        : { MORPH_P14F_AUTHORIZED: "yes", MORPH_P14F_GENERATION_MODEL: NEON },
    "public",
  ));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await page.evaluate(() => window.morph?.theme.set("light"));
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
const theme = async (t: "light" | "dark") => {
  await page.evaluate((x) => window.morph?.theme.set(x), t);
  await expect(page.locator("html")).toHaveAttribute("data-theme", t);
  await page.waitForTimeout(600);
};
/** Mean luminance (0-255) of the attached website view, from its own rendered pixels. */
const pageLuminance = async () => {
  const id = (await views(app)).attached[0]?.webContentsId;
  if (id === undefined) return null;
  return app.evaluate(async ({ webContents }, wcId) => {
    const wc = webContents.fromId(wcId);
    if (!wc) return null;
    const image = await wc.capturePage();
    const { width, height } = image.getSize();
    const bitmap = image.toBitmap();
    if (!width || !height || !bitmap.length) return null;
    let sum = 0;
    let n = 0;
    for (let i = 0; i + 3 < bitmap.length; i += 4 * 97) {
      sum += ((bitmap[i] ?? 0) + (bitmap[i + 1] ?? 0) + (bitmap[i + 2] ?? 0)) / 3;
      n++;
    }
    return n ? Math.round(sum / n) : null;
  }, id);
};
const size = (w: number, h: number) =>
  app.evaluate(
    ({ BrowserWindow }, [width, height]) => {
      BrowserWindow.getAllWindows()[0]?.setSize(width, height);
    },
    [w, h] as const,
  );

for (const site of chosen)
  test(`live: ${site.name}`, async () => {
    test.setTimeout(300_000);
    test.skip(!!halted, `halted: ${halted}`);
    const before = claims();
    test.skip(
      stopped() || allowance - before < 2,
      `insufficient claims (${before}/${allowance} used)`,
    );
    const out = corrections
      ? resolve(showcase, site.slug, "corrected")
      : resolve(showcase, site.slug);
    mkdirSync(out, { recursive: true });
    const shots: Record<string, string> = {};
    const shot = async (name: string) => {
      await page.waitForTimeout(500);
      shots[name] = await captureNative(app, resolve(out, `${name}.png`));
    };
    const record: Record<string, unknown> = {
      site: site.name,
      url: site.url,
      origin: "live",
      ...(corrections ? { batch: rerun ? "AD-55 rerun" : "AD-54 corrections" } : {}),
      model: { analysis: FLASH, generation: NEON },
      startedAt: new Date().toISOString(),
      claimsBefore: before,
    };

    await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      site.url,
    );
    await expect
      .poll(async () => ((t) => t?.lifecycle === "ready" && !t.loading)(await active()), {
        timeout: 60_000,
      })
      .toBe(true)
      .catch(() => undefined);
    await page.waitForTimeout(2500);
    const tab = await active();
    if (tab?.lifecycle !== "ready") throw new Error(`${site.name} did not load`);
    record.finalUrl = tab.url;
    await shot("original-light");
    // Only a website that renders dark by itself gets an original-dark capture (AD-54).
    await theme("dark");
    await page.waitForTimeout(1200);
    const luminance = await pageLuminance();
    record.websiteAppearance = {
      darkLuminance: luminance,
      rendersDark: luminance !== null && luminance < 110,
    };
    if (luminance !== null && luminance < 110) await shot("original-dark");
    await theme("light");

    const finish = await measureMorph(page, tab.id);
    const terminal = await page.evaluateHandle((id) => {
      let last: MorphEvent | undefined;
      const stop = window.morph?.generation.onProgress((event) => {
        if (event.tabId !== id) return;
        if (event.pack) last = { ...(last ?? event), ...event };
        else if (last) last = { ...last, ...event };
        else last = event;
      });
      return () => {
        stop?.();
        return last;
      };
    }, tab.id);
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    const view = page.locator("[data-testid='morph-view']:not([hidden])");
    // The one-time Gateway notice appears on the first Morph only; Continue starts it.
    const continueButton = view.getByTestId("morph-continue");
    if (await continueButton.isVisible().catch(() => false)) await continueButton.click();
    await expect
      .poll(() => view.getAttribute("data-state"), { timeout: 200_000 })
      .toMatch(/^(completed|cancelled|stale|failed)$/);
    const state = await view.getAttribute("data-state");
    const event = await terminal.evaluate((read) => read());
    const measured = await finish();
    record.state = state;
    record.finishedAt = new Date().toISOString();
    record.claimsUsed = claims() - before;
    record.objective = event?.pack?.objective;
    record.metrics = event?.metrics;
    record.diagnostics = event?.diagnostics;
    record.timing = {
      firstComponentMs: measured.firstComponentMs,
      completionMs: measured.completionMs,
      terminalMs: measured.terminalMs,
      previews: measured.previews,
    };
    record.evidence = {
      records: event?.pack?.records.length,
      bindings: measured.bindings,
      matched: measured.matched,
      pinned: measured.pinned,
      citations: measured.citations,
      requirements: event?.pack?.requirements?.map((r) => ({ text: r.text, matched: r.matched })),
      limitations: event?.pack?.limitations,
    };
    record.intent = event?.intent;
    record.program = event?.program;
    record.components = measured.components;
    if (review && event?.pack)
      writeFileSync(
        resolve(review, `${site.slug}-pack.json`),
        JSON.stringify(
          event.pack.records.map((r, i) => ({
            alias: `e${i + 1}`,
            kind: r.kind,
            section: r.headings.at(-1),
            text: r.text,
            fields: r.fields.map((f) => `${f.label}: ${f.text}`),
            media: r.media?.src,
          })),
          null,
          2,
        ),
      );

    if (state !== "completed") {
      record.message = event?.message;
      await shot("failure");
      const code = JSON.stringify(event?.diagnostics ?? []) + (event?.message ?? "");
      if (/auth|quota|billing|credit|promotion|payment|rate.?limit/i.test(code))
        halted = `${site.name}: provider refusal`;
    } else {
      await view
        .locator(".mu-media img")
        .first()
        .waitFor({ timeout: 12_000 })
        .catch(() => undefined);
      await page.waitForTimeout(1200);
      record.images = {
        shown: await view.locator(".mu-media img").count(),
        unavailable: await view.locator(".mu-media[data-state='unavailable']").count(),
      };
      await view.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
      await shot("morph-light");
      // Locally computed statistics, rankings and scope notes, recorded for verification.
      record.computed = {
        stats: await view.locator(".mu-stat").allInnerTexts(),
        ranking: await view.locator(".mu-ranking li").allInnerTexts(),
        scope: await view.locator(".mu-scope, .mu-count").allInnerTexts(),
      };
      const detail = view.locator(".mu-stat, .mu-ranking, .mu-scope").first();
      if (await detail.count()) {
        await detail.scrollIntoViewIfNeeded();
        await shot("morph-detail");
        await view.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
      }
      // One real interaction: the first available control of the generated interface.
      const rail = view.locator(".mu-rail [role='tab']");
      const topics = view.locator(".mu-explorer-list [role='tab']");
      const sort = view.getByLabel("Sort records");
      if ((await rail.count()) > 1) {
        await rail.nth(1).scrollIntoViewIfNeeded();
        await rail.nth(1).click();
        record.interaction = "Process: selected stage 2";
      } else if ((await topics.count()) > 1) {
        await topics.nth(1).scrollIntoViewIfNeeded();
        await topics.nth(1).click();
        record.interaction = "Explorer: selected topic 2";
      } else if ((await sort.count()) > 0) {
        await sort.first().scrollIntoViewIfNeeded();
        await sort.first().selectOption("descending");
        record.interaction = "RecordSort: descending";
      } else {
        await view.locator(".mu-cite").first().click();
        record.interaction = "Citation: opened source inspection";
      }
      await page.waitForTimeout(500);
      await shot("interaction");
      if (
        await page
          .getByLabel("Close sources")
          .isVisible()
          .catch(() => false)
      )
        await page.getByLabel("Close sources").click();
      await view.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
      await theme("dark");
      await shot("morph-dark");
      await theme("light");
      await size(820, 900);
      await page.waitForTimeout(600);
      record.narrowOverflow = await view
        .locator(".mv-scroll")
        .evaluate((el) => el.scrollWidth > el.clientWidth);
      await shot("morph-narrow");
      await size(1440, 900);
    }
    record.screenshots = shots;
    writeFileSync(resolve(out, "record.json"), `${JSON.stringify(record, null, 2)}\n`);
    console.info(
      `p14f-live ${site.slug} ${state} claims=${record.claimsUsed} first=${measured.firstComponentMs} done=${measured.completionMs}`,
    );
    // Back to Original so the next site starts from the same state.
    await page.getByRole("button", { name: "Original", exact: true }).click();
  });
