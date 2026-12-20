import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MorphEvent } from "@morph/contracts";
import { type ElectronApplication, expect, type Locator, type Page, test } from "@playwright/test";
import { captureWindow, inView, launch, snapshot, views } from "./helpers";
import { measureMorph } from "./morph-measure";

/**
 * P14D live acceptance (AD-51). `probe` captures and packs the target locally with no Gateway
 * call. `live` runs exactly one Morph operation for one target in the real Electron browser:
 * one analysis, the primary generation and, when MORPH_P14D_CANDIDATE is set, the candidate
 * generation from the identical validated plan. Then only local interactions run and the ledger
 * must not move. One target per run, no retries. Generated programs and usage are written to the
 * ignored test-results directory for factual review; screenshots are genuine and never edited.
 */
const targets = {
  photosynthesis: {
    url: "https://en.wikipedia.org/wiki/Photosynthesis",
    objective:
      "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.",
  },
  // Selected before live testing as the second, unfamiliar image-rich article.
  pluto: {
    url: "https://en.wikipedia.org/wiki/Pluto",
    objective:
      "Understand Pluto: what it is made of, how it was discovered, and why it is no longer classed as a planet.",
  },
} as const;
const mode = process.env.MORPH_P14D_BENCHMARK;
const target = process.env.MORPH_P14D_TARGET as keyof typeof targets | undefined;
const primaryModel = process.env.MORPH_P14D_GENERATION_MODEL ?? "google/gemini-4-hydrogen-free";
const shots = resolve(import.meta.dirname, "../../docs/design/screenshots/p14d-live");
const records = resolve(import.meta.dirname, "../../test-results/p14d-live");
const ledger = resolve(import.meta.dirname, "../../apps/api/.p14d-budget");
const claims = () => readdirSync(ledger).filter((n) => n !== "stop").length;
const short = (model: string | undefined) =>
  model
    ?.split("/")
    .at(-1)
    ?.split("-")
    .find((p) => /^[a-z]{4,}$/.test(p) && !["gemini", "free"].includes(p)) ?? "model";

async function open(page: Page, url: string) {
  await page.getByTestId("new-tab-input").fill(url);
  await page.getByTestId("new-tab-input").press("Enter");
  const tab = async () =>
    (await snapshot(page)).tabs.find(
      (t) => t.url?.split("#")[0] === url && t.lifecycle === "ready",
    );
  await expect.poll(async () => !!(await tab()), { timeout: 30000 }).toBe(true);
  await expect.poll(async () => (await tab())?.loading, { timeout: 30000 }).toBe(false);
  const found = await tab();
  if (!found) throw new Error("Source did not load");
  return found;
}
const theme = (page: Page, value: "light" | "dark") =>
  page.evaluate((v) => window.morph?.theme.set(v), value);
const size = (app: ElectronApplication, w: number, h: number) =>
  app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0]?.setSize(d.w, d.h), {
    w,
    h,
  });

/** Screens of the generated surface from the top, for review of the whole composition. */
async function screens(app: ElectronApplication, surface: Locator, name: string, count = 4) {
  const scroller = surface.locator(".mv-scroll");
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
  for (let i = 1; i <= count; i++) {
    await surface.page().waitForTimeout(500);
    await captureWindow(app, resolve(shots, `${name}${i === 1 ? "" : `-${i}`}.png`));
    const more = await scroller.evaluate((el) => {
      const before = el.scrollTop;
      el.scrollBy({ top: el.clientHeight * 0.85 });
      return el.scrollTop > before;
    });
    if (!more) break;
  }
  await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
}

test("P14D live Morph acceptance", async () => {
  const chosen = target ? targets[target] : undefined;
  test.skip(
    (mode !== "probe" && mode !== "live") || !chosen,
    "Requires MORPH_P14D_BENCHMARK=probe|live and MORPH_P14D_TARGET=photosynthesis|pluto",
  );
  if (!chosen || !target || test.info().retry || test.info().repeatEachIndex)
    throw new Error("Select one approved target. Repeats are disabled.");
  test.setTimeout(300000);
  mkdirSync(shots, { recursive: true });
  mkdirSync(records, { recursive: true });
  const { app, page } = await launch(undefined, {}, "public");
  try {
    await expect
      .poll(() =>
        page.evaluate(
          async ({ live, primaryModel }) => {
            const state = await window.morph?.api.getState();
            if (!state?.ok || state.value.state !== "ready") return false;
            const { health } = state.value;
            return (
              health.generationPaused === !live &&
              health.gatewayCredential === "configured" &&
              (!live || health.accounting === "ledger") &&
              health.models.analysis === "google/gemini-3.6-flash-free" &&
              health.models.generation === primaryModel
            );
          },
          { live: mode === "live", primaryModel },
        ),
      )
      .toBe(true);
    await size(app, 1440, 900);
    await theme(page, "light");
    const tab = await open(page, chosen.url);
    await page.waitForTimeout(1500);
    // The intended language edition: a redirect to another edition stops the run before any claim.
    expect(new URL(tab.url ?? "").hostname).toBe(new URL(chosen.url).hostname);
    const capture = (file: string) => captureWindow(app, resolve(shots, `${target}-${file}.png`));
    if (mode === "probe") {
      const pack = await page.evaluate(
        async ({ ref, objective }) => {
          await window.morph?.capture.page(ref);
          const status = await window.morph?.context.status();
          const key =
            status?.ok && status.value.snapshots.find((s) => s.key.tabId === ref.tabId)?.key;
          if (!key) return null;
          const data = await window.morph?.context.inspect({ objective, sources: [key] });
          return data?.ok ? data.value.pack : null;
        },
        { ref: { tabId: tab.id, pageInstanceId: tab.pageInstanceId }, objective: chosen.objective },
      );
      // Optional local evidence dump for factual review (ignored directory, public page only).
      if (process.env.MORPH_P14D_DUMP === "1" && pack)
        writeFileSync(
          resolve(records, `${target}-pack.json`),
          JSON.stringify(
            pack.records.map((r, i) => ({
              alias: `e${i + 1}`,
              kind: r.kind,
              section: r.headings.at(-1),
              text: r.text,
              fields: r.fields.map((f) => f.text),
              media: r.media && { src: r.media.src, w: r.media.naturalWidth || r.media.width },
            })),
            null,
            2,
          ),
        );
      console.info(
        `P14D probe ${target}`,
        JSON.stringify({
          records: pack?.records.length,
          images: pack?.records.filter((r) => r.media).length,
          tokens: pack?.estimatedTokens,
          requirements: pack?.requirements?.map((r) => r.matched),
          limitations: pack?.limitations,
        }),
      );
      expect(pack?.records.length).toBeGreaterThan(0);
      return;
    }

    const nativeId = (await views(app)).attached[0]?.webContentsId;
    const originalTime = await inView<number>(app, "performance.timeOrigin");
    await capture("original-light");
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    const surface = page.getByTestId("morph-view");
    await expect(surface).toHaveAttribute("data-state", "idle");
    const startClaims = claims();
    if (startClaims > 4 || readdirSync(ledger).includes("stop"))
      throw new Error("Insufficient authorized P14D attempts");
    await surface.getByRole("textbox", { name: "Objective", exact: true }).fill(chosen.objective);
    await surface.getByRole("checkbox", { name: /Send this objective/ }).check();
    const finish = await measureMorph(page, tab.id);
    const completed = await page.evaluateHandle((id) => {
      let last: MorphEvent | undefined;
      const stop = window.morph?.generation.onProgress((event) => {
        // The completed event, or the terminal failure with its bounded diagnostics.
        if (event.tabId !== id) return;
        if ((event.state === "completed" && event.program) || event.state === "failed")
          last = event;
      });
      return () => {
        stop?.();
        return last;
      };
    }, tab.id);
    await surface.getByRole("button", { name: "Morph this page" }).click();
    await expect
      .poll(() => surface.getAttribute("data-state"), { timeout: 200000 })
      .toMatch(/^(completed|cancelled|stale|failed)$/);
    const generated = claims();
    const state = await surface.getAttribute("data-state");
    const report = await finish();
    if (state !== "completed") {
      // Persist the terminal diagnostics before anything else can truncate them.
      const terminal = await completed.evaluate((read) => read());
      writeFileSync(
        resolve(records, `${target}-failure.json`),
        JSON.stringify(
          {
            state,
            message: terminal?.message,
            diagnostics: terminal?.diagnostics,
            claims: generated - startClaims,
            report,
          },
          null,
          2,
        ),
      );
      console.info(
        "Terminal state",
        state,
        await surface.locator(".mv-status").first().textContent(),
        JSON.stringify({ report, claims: generated - startClaims }),
      );
      await capture("failure");
      throw new Error("Live generation did not complete");
    }
    const event = await completed.evaluate((read) => read());
    // Programs, plan and usage for factual review. Ignored directory, never committed.
    writeFileSync(
      resolve(records, `${target}.json`),
      JSON.stringify(
        {
          objective: chosen.objective,
          requirements: event?.pack?.requirements,
          intent: event?.intent,
          program: event?.program,
          metrics: event?.metrics,
          diagnostics: event?.diagnostics,
          benchmark: event?.benchmark,
          report,
          claims: generated - startClaims,
        },
        null,
        2,
      ),
    );
    await expect(surface.locator(".mu-stack")).toBeVisible();
    const images = async () => ({
      ready: await surface.locator(".mu-media img").count(),
      unavailable: await surface.locator(".mu-media[data-state='unavailable']").count(),
    });
    await expect
      .poll(async () => (await surface.locator(".mu-media[data-state='loading']").count()) === 0, {
        timeout: 20000,
      })
      .toBe(true);
    const variants = [
      { name: short(primaryModel), program: true },
      ...(event?.benchmark?.program ? [{ name: short(event.benchmark.model), program: true }] : []),
    ];
    const media: Record<string, { ready: number; unavailable: number }> = {};
    const interactions: Record<string, string[]> = {};
    for (const variant of variants) {
      const label = variant.name[0]?.toUpperCase() + variant.name.slice(1);
      if (event?.benchmark) {
        await surface
          .getByRole("group", { name: "Generation model" })
          .getByRole("button", { name: label })
          .click();
        await expect(surface.locator(".mu-stack")).toBeVisible();
        await page.waitForTimeout(800);
      }
      await expect
        .poll(
          async () => (await surface.locator(".mu-media[data-state='loading']").count()) === 0,
          {
            timeout: 20000,
          },
        )
        .toBe(true);
      media[variant.name] = await images();
      const name = `${target}-${variant.name}`;
      await theme(page, "light");
      await screens(app, surface, `${name}-light`);
      await theme(page, "dark");
      await page.waitForTimeout(400);
      await captureWindow(app, resolve(shots, `${name}-dark.png`));
      await size(app, 820, 900);
      await page.waitForTimeout(600);
      await captureWindow(app, resolve(shots, `${name}-narrow-dark.png`));
      const narrowOverflow = await surface
        .locator(".mv-scroll")
        .evaluate((el) => el.scrollWidth > el.clientWidth);
      expect(narrowOverflow).toBe(false);
      await size(app, 1440, 900);
      await theme(page, "light");
      const done: string[] = [];
      // A content-specific interaction, whichever the model composed.
      for (const selector of [
        ".mu-rail [role='tab']",
        ".mu-explorer-list [role='tab']",
        ".mu-thumbs [role='tab']",
        ".mu-tabs button",
      ]) {
        const items = surface.locator(selector);
        if ((await items.count()) > 1) {
          await items.nth(1).scrollIntoViewIfNeeded();
          await items.nth(1).click();
          await page.waitForTimeout(400);
          await captureWindow(app, resolve(shots, `${name}-interaction-${done.length + 1}.png`));
          done.push(selector);
        }
      }
      interactions[variant.name] = done;
      // Source media inspection.
      const image = surface.locator("button.mu-media:not(:disabled)").first();
      if (await image.count()) {
        await image.scrollIntoViewIfNeeded();
        await image.click();
        await expect(surface.locator(".mu-lightbox img")).toBeVisible();
        await page.waitForTimeout(400);
        await captureWindow(app, resolve(shots, `${name}-media-inspect.png`));
        await page.keyboard.press("Escape");
        await expect(surface.locator(".mu-lightbox")).toHaveCount(0);
      }
      // Source inspection from a citation.
      await surface.locator(".mv-scroll").evaluate((el) => el.scrollTo({ top: 0 }));
      await surface.locator(".mu .mu-cite").first().click();
      await expect(surface.locator("aside article p").first()).toBeVisible();
      await page.waitForTimeout(400);
      await captureWindow(app, resolve(shots, `${name}-source.png`));
      await surface.getByLabel("Close sources").click();
    }
    // Original keeps the same live document; the completed result is reused without a request.
    await page.getByRole("button", { name: "Original", exact: true }).click();
    await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(nativeId);
    expect(await inView<number>(app, "performance.timeOrigin")).toBe(originalTime);
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    await expect(surface).toHaveAttribute("data-state", "completed");
    const after = claims();
    console.info(
      `P14D ${target}`,
      JSON.stringify({
        claims: generated - startClaims,
        localClaims: after - generated,
        firstComponentMs: report.firstComponentMs,
        completionMs: report.completionMs,
        components: report.components,
        media,
        interactions,
        primary: {
          model: event?.metrics?.model,
          usage: event?.metrics?.usage,
          diagnostics: event?.diagnostics?.map((d) => ({
            stage: d.stage,
            model: d.requested,
            status: d.status,
            finish: d.finish,
            firstContentMs: d.firstContentMs,
            durationMs: d.durationMs,
            usage: d.usage,
            parserError: d.parserError,
          })),
        },
        candidate: event?.benchmark && {
          model: event.benchmark.model,
          valid: !!event.benchmark.program,
          error: event.benchmark.error,
          usage: event.benchmark.usage,
          durationMs: event.benchmark.durationMs,
          firstContentMs: event.benchmark.diagnostics[0]?.firstContentMs,
          parserError: event.benchmark.diagnostics[0]?.parserError,
          components: event.benchmark.program?.match(/[A-Z][a-zA-Z]+(?=\()/g),
        },
      }),
    );
    expect(after).toBe(generated);
    expect(report.metrics?.analysis.evidence).toBe("verified");
    expect(report.pinned).toBe(true);
  } finally {
    await app.close();
  }
});
