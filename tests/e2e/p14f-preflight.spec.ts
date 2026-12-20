import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  automaticObjective,
  type CaptureOutcome,
  type ContextPack,
  mediaRegistry,
} from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { urlEligibility } from "../../packages/capture-engine/src/eligibility";
import { launch, snapshot } from "./helpers";

/**
 * Phase 14F zero-Gateway preflight. Opens each candidate in the real Electron browser and records
 * whether it loads publicly, passes eligibility, what deterministic capture and context assembly
 * keep for its automatic objective, which images register and retrieve through main's production
 * media policy, and the local latencies. Nothing here can call analysis or generation. Only
 * counts, timings, hosts and short labels are written (test-results/p14f/preflight.json).
 * Opt-in: MORPH_PUBLIC_COMPAT=1. Candidates: MORPH_P14F_URLS (comma-separated) or the defaults.
 * MORPH_P14F_PACK_DIR writes each full pack to a local directory (outside the repository) for
 * offline diagnosis.
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");
test.describe.configure({ mode: "serial" });

const defaults = [
  "https://en.wikipedia.org/wiki/Pluto",
  "https://news.ycombinator.com/",
  "https://github.com/electron/electron/issues",
  "https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array",
  "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map",
  "https://arxiv.org/abs/1706.03762",
  "https://www.reddit.com/r/explainlikeimfive/comments/1hk2zny/",
  "https://www.imdb.com/chart/top/",
  "https://en.wikivoyage.org/wiki/Kyoto",
  "https://www.ikea.com/us/en/cat/sofas-fu003/",
];
const urls = process.env.MORPH_P14F_URLS?.split(",").filter(Boolean) ?? defaults;
const report: Record<string, unknown>[] = [];
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launch(undefined, { MORPH_MEDIA_TRACE: "1" }, "public"));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
});
test.afterAll(async () => {
  await app?.close();
  const dir = resolve(import.meta.dirname, "../../test-results/p14f");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "preflight.json"), `${JSON.stringify(report, null, 2)}\n`);
});

const active = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};

for (const [index, url] of urls.entries())
  test(`preflight ${index + 1} ${new URL(url).hostname}`, async () => {
    test.setTimeout(150_000);
    const entry: Record<string, unknown> = { url, host: new URL(url).hostname };
    report.push(entry);
    const t0 = Date.now();
    await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      url,
    );
    await expect
      .poll(
        async () =>
          ((t) => t?.lifecycle !== "loading" && t?.lifecycle !== "new" && !t?.loading)(
            await active(),
          ),
        {
          timeout: 60_000,
        },
      )
      .toBe(true)
      .catch(() => undefined);
    await page.waitForTimeout(2500);
    // An automatic browser check may finish by itself; it is never solved or bypassed here.
    for (
      let i = 0;
      i < 6 && /just a moment|confirm you are human|verify/i.test((await active())?.title ?? "");
      i++
    )
      await page.waitForTimeout(2500);
    // Optional extra settle time for pages that keep background frames loading.
    for (
      let i = 0;
      i < Number(process.env.MORPH_P14F_SETTLE ?? 0) && (await active())?.lifecycle === "loading";
      i++
    )
      await page.waitForTimeout(5000);
    const tab = await active();
    entry.challenge = /just a moment|confirm you are human|verify/i.test(tab?.title ?? "");
    if (tab?.url && new URL(tab.url).hostname !== new URL(url).hostname) entry.redirected = true;
    entry.loadMs = Date.now() - t0;
    entry.lifecycle = tab?.lifecycle;
    entry.finalUrl = tab?.url;
    entry.title = tab?.title?.slice(0, 120);
    entry.eligibility = tab?.url ? urlEligibility(tab.url, { allowLoopback: false }) : ["no-url"];
    // Pages that keep loading background resources are still captured once their document is
    // real (not a check page); capture itself enforces eligibility.
    if (!tab || (tab.lifecycle !== "ready" && (tab.lifecycle !== "loading" || entry.challenge)))
      return;
    const ref = { tabId: tab.id, pageInstanceId: tab.pageInstanceId };
    const c0 = Date.now();
    const capture = (await page.evaluate((r) => window.morph?.capture.page(r), ref)) as
      | { ok: true; value: CaptureOutcome }
      | { ok: false; error: { code: string; message: string } };
    entry.captureMs = Date.now() - c0;
    if (!capture.ok) {
      entry.capture = capture.error.code;
      return;
    }
    entry.capture = capture.value.status;
    if (capture.value.status !== "captured") {
      entry.ineligible = capture.value.status === "ineligible" ? capture.value.reasons : null;
      return;
    }
    const graph = capture.value.graph;
    const kinds: Record<string, number> = {};
    for (const b of graph.blocks) kinds[b.kind] = (kinds[b.kind] ?? 0) + 1;
    entry.blocks = graph.blocks.length;
    entry.kinds = kinds;
    entry.pageType = graph.pageType;
    entry.coverage = graph.coverage.status;
    // Pages with password, payment or one-time-code inputs are never analyzed (projection policy),
    // so they are ineligible for the benchmark even when they load and capture (P14F, TMDB).
    entry.sensitiveFields = graph.coverage.excluded.sensitiveFields;
    if (graph.coverage.excluded.sensitiveFields) entry.ineligible = ["sensitive-fields"];
    entry.recordImageFields = graph.blocks.reduce(
      (n, b) =>
        n +
        (b.kind === "dataset"
          ? b.records.reduce(
              (m, r) => m + r.values.filter((v, i) => v && b.fields[i]?.role === "image").length,
              0,
            )
          : 0),
      0,
    );
    // Exactly the objective main derives for an automatic start (P14F).
    const objective = automaticObjective(graph.source.title, graph.source.url, graph.pageType);
    entry.objective = objective;
    const x0 = Date.now();
    const pack: ContextPack | null = await page.evaluate(
      async ({ ref, objective }) => {
        const state = await window.morph?.context.status();
        const key = state?.ok && state.value.snapshots.find((s) => s.key.tabId === ref.tabId)?.key;
        if (!key) return null;
        const data = await window.morph?.context.inspect({ objective, sources: [key] });
        return data?.ok ? data.value.pack : null;
      },
      { ref, objective },
    );
    entry.contextMs = Date.now() - x0;
    if (!pack) return;
    const registry = mediaRegistry(pack.records);
    // Local diagnosis only: the full pack goes to a directory outside the repository.
    if (process.env.MORPH_P14F_PACK_DIR)
      writeFileSync(
        resolve(process.env.MORPH_P14F_PACK_DIR, `${index + 1}-${new URL(url).hostname}.json`),
        JSON.stringify(pack),
      );
    if (process.env.MORPH_P14F_DEBUG === "1") {
      entry.debugRecords = pack.records.map((r) => ({
        kind: r.kind,
        unit: r.reference.unit,
        chars: r.text.length,
        head: r.text.slice(0, 70),
        media: r.media ? r.media.src.replace(/^https?:\/\//, "").split("/")[0] : null,
      }));
      entry.debugLists = graph.blocks.flatMap((b) =>
        b.kind === "list"
          ? [
              {
                region: b.region,
                items: b.items.length,
                chars: b.items.reduce((n, i) => n + i.text.length, 0),
                first: b.items[0]?.text.slice(0, 80),
              },
            ]
          : [],
      );
      entry.debugDatasets = graph.blocks.flatMap((b) =>
        b.kind === "dataset"
          ? [
              {
                records: b.records.length,
                fields: b.fields.map((f) => `${f.role}:${f.label}`).slice(0, 8),
                imageUrls: b.records
                  .flatMap((r) => r.values.filter((v, i) => v && b.fields[i]?.role === "image"))
                  .slice(0, 3)
                  .map((v) => (v?.url ?? "NO-URL").slice(0, 60)),
              },
            ]
          : [],
      );
    }
    entry.pack = {
      records: pack.records.length,
      tokens: pack.estimatedTokens,
      kinds: pack.records.reduce<Record<string, number>>((m, r) => {
        m[r.kind] = (m[r.kind] ?? 0) + 1;
        return m;
      }, {}),
      requirements: pack.requirements?.map((r) => r.matched),
      limitations: pack.limitations,
      registry: registry.length,
    };
    const m0 = Date.now();
    const retrieved = (await app.evaluate(
      async (_e, list) =>
        (
          globalThis as { __morphMediaTrace?: (s: string[]) => Promise<unknown[]> }
        ).__morphMediaTrace?.(list) ?? [],
      registry.map((a) => a.media.src),
    )) as { status: string; reason?: string }[];
    entry.mediaMs = Date.now() - m0;
    entry.media = {
      ready: retrieved.filter((r) => r.status === "ready").length,
      failed: retrieved.filter((r) => r.status !== "ready").map((r) => r.reason),
      failedSources: retrieved.flatMap((r, i) =>
        r.status === "ready" ? [] : [registry[i]?.media.src.split("?")[0]?.slice(-90)],
      ),
    };
    console.log(`p14f ${JSON.stringify(entry)}`);
  });
