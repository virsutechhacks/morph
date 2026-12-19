import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CaptureOutcome, ContextPack, LoadMoreOutcome } from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { launch, snapshot, views } from "./helpers";

/**
 * P13-03 real-website compatibility (AD-49). Each target is opened in the running Electron browser
 * and goes through deterministic capture and context assembly only: no Gateway request is
 * possible, because nothing here calls analysis or generation. Evidence correctness is checked
 * by reading the live document's rendered text from a test-only isolated world and confirming
 * every packed record (or each of its fields) appears there. Only counts, timings, types and
 * application-owned reasons are reported, never page text. Opt-in: MORPH_PUBLIC_COMPAT=1.
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");
test.describe.configure({ mode: "serial" });

const targets = [
  ["wikipedia", "https://en.wikipedia.org/wiki/Photosynthesis", "stages of photosynthesis"],
  ["hacker-news", "https://news.ycombinator.com/", "stories points comments"],
  ["github", "https://github.com/electron/electron", "repository files and readme"],
  [
    "mdn",
    "https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch",
    "making fetch requests and handling responses",
  ],
  ["arxiv", "https://arxiv.org/abs/1706.03762", "paper title authors abstract"],
  [
    "electron-docs",
    "https://www.electronjs.org/docs/latest/tutorial/process-model",
    "main and renderer processes",
  ],
  ["tauri-docs", "https://v2.tauri.app/concept/process-model/", "core and webview processes"],
  ["infinite-scroll", "https://quotes.toscrape.com/scroll", "quotes and authors"],
] as const;

let app: ElectronApplication;
let page: Page;
const report: Record<string, unknown>[] = [];

test.beforeAll(async () => {
  ({ app, page } = await launch(undefined, {}, "public"));
});
test.afterAll(async () => {
  await app?.close();
  const dir = resolve(import.meta.dirname, "../../test-results/compatibility");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "report.json"), JSON.stringify(report, null, 2));
});

const activeTab = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const normalize = (text: string) =>
  text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

// Rendered text, open shadow roots (which innerText skips) and image alternatives, the sources
// capture reads from.
const reference = `(() => {
  const out = [document.body ? document.body.innerText : ""];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) { out.push(el.shadowRoot.textContent || ""); walk(el.shadowRoot); }
      if (el instanceof HTMLImageElement && el.alt) out.push(el.alt);
      const label = el.getAttribute("aria-label");
      if (label) out.push(label);
    }
  };
  walk(document);
  return out.join("\\n");
})()`;
/** The attached tab's reference text, read in an isolated world by the test harness only. */
async function renderedText(): Promise<string> {
  const id = (await views(app)).attached[0]?.webContentsId;
  if (!id) throw new Error("No attached website view");
  return app.evaluate(
    ({ webContents }, { id, code }) =>
      webContents.fromId(id)?.executeJavaScriptInIsolatedWorld(1999, [{ code }]) as Promise<string>,
    { id, code: reference },
  );
}

for (const [name, url, objective] of targets)
  test(`compatibility: ${name}`, async () => {
    test.setTimeout(120_000);
    const started = Date.now();
    const opened = await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      url,
    );
    expect(opened?.ok).toBe(true);
    let navigation: { ok: boolean; ms: number; lifecycle: string | undefined } = {
      ok: false,
      ms: 0,
      lifecycle: undefined,
    };
    try {
      await expect
        .poll(
          async () => {
            const tab = await activeTab();
            return tab?.lifecycle === "ready" && !tab.loading;
          },
          { timeout: 45_000 },
        )
        .toBe(true);
      navigation = { ok: true, ms: Date.now() - started, lifecycle: "ready" };
    } catch {
      navigation = {
        ok: false,
        ms: Date.now() - started,
        lifecycle: (await activeTab())?.lifecycle,
      };
    }
    const entry: Record<string, unknown> = { name, url, navigation };
    report.push(entry);
    expect(navigation.ok, `${name} did not finish loading`).toBe(true);
    await page.waitForTimeout(1500); // let late layout settle; capture reads what is rendered

    const tab = await activeTab();
    if (!tab) throw new Error("No active tab");
    const ref = { tabId: tab.id, pageInstanceId: tab.pageInstanceId };
    const capture = (await page.evaluate((r) => window.morph?.capture.page(r), ref)) as
      | { ok: true; value: CaptureOutcome }
      | { ok: false; error: { code: string } };
    if (!capture.ok) {
      entry.eligibility = { status: "error", code: capture.error.code };
      throw new Error(`capture failed: ${capture.error.code}`);
    }
    if (capture.value.status !== "captured") {
      // Withheld pages are a valid, honest outcome; the reasons are application-owned.
      entry.eligibility = { status: capture.value.status, reasons: capture.value.reasons };
      return;
    }
    const graph = capture.value.graph;
    const { counts } = graph.coverage;
    entry.eligibility = { status: "captured" };
    entry.extraction = {
      pageType: graph.pageType,
      coverage: graph.coverage.status,
      reasons: graph.coverage.reasons,
      blocks: counts.blocks,
      headings: counts.headings,
      paragraphs: counts.paragraphs,
      lists: counts.lists,
      tables: counts.tables,
      code: counts.code,
      datasets: counts.datasets,
      records: counts.records,
      contentTypes: [...new Set(graph.blocks.map((b) => b.kind))].sort(),
      extractMs: Math.round(graph.timings.extractMs),
      captureMs: Math.round(graph.timings.totalMs),
      budgetMs: graph.timings.budgetMs,
    };
    expect(graph.timings.totalMs).toBeLessThanOrEqual(graph.timings.budgetMs);

    const inspected = await page.evaluate(
      async ({ ref, objective }) => {
        const state = await window.morph?.context.status();
        if (!state?.ok) return null;
        const key = state.value.snapshots.find((s) => s.key.tabId === ref.tabId)?.key;
        if (!key) return null;
        const begin = performance.now();
        const data = await window.morph?.context.inspect({ objective, sources: [key] });
        return data?.ok ? { value: data.value, roundTripMs: performance.now() - begin, key } : null;
      },
      { ref, objective },
    );
    if (!inspected) throw new Error("Context assembly failed");
    const pack: ContextPack = inspected.value.pack;
    // Only the selected source, within the single-tab budget.
    expect(new Set(pack.records.map((r) => r.reference.snapshotId))).toEqual(
      new Set([inspected.key.snapshotId]),
    );
    expect(pack.estimatedTokens).toBeLessThanOrEqual(12_000);

    // Capture drops footnote markers such as [12] by design, so the reference drops them too.
    const text = normalize(
      (await renderedText()).replace(
        /\[(?:\d{1,4}|[a-z]{1,2}|note \d{1,3}|citation needed)\]/gi,
        "",
      ),
    );
    // Image evidence is its alternative text followed by its caption, found separately.
    const present = (value: string, kind: string) => {
      const n = normalize(value);
      if (text.includes(n)) return true;
      if (kind !== "image") return false;
      return [...n.matchAll(/ /g)].some(
        (m) => text.includes(n.slice(0, m.index)) && text.includes(n.slice((m.index ?? 0) + 1)),
      );
    };
    const pieces = pack.records.map((r) => {
      const parts = r.fields.length
        ? r.fields.flatMap((f) =>
            (f.text ?? "").trim().length > 1
              ? [{ text: f.text ?? "", role: f.labelSource ?? "unlabelled" }]
              : [],
          )
        : [{ text: r.text, role: r.kind }];
      const unmatched = parts.filter((p) => !present(p.text, r.kind));
      return {
        kind: r.kind,
        parts: parts.length,
        found: parts.length - unmatched.length,
        roles: unmatched.map((p) => p.role),
      };
    });
    const exact = pieces.filter((p) => p.parts > 0 && p.found === p.parts).length;
    const partial = pieces.filter((p) => p.found > 0 && p.found < p.parts).length;
    entry.evidence = {
      records: pack.records.length,
      kinds: [...new Set(pack.records.map((r) => r.kind))].sort(),
      exact,
      partial,
      missing: pieces.length - exact - partial,
      // Kinds and field roles of unmatched pieces only, never their text.
      unmatched: pieces.flatMap((p) =>
        p.found < p.parts ? [`${p.kind}:${p.roles.join("+")}`] : [],
      ),
      targets: pack.records.filter((r) => r.reference.target).length,
      tokens: pack.estimatedTokens,
      truncated: pack.truncated,
      limitations: pack.limitations,
      searchMs: Math.round(inspected.value.searchMs),
      assemblyMs: Math.round(inspected.value.assemblyMs),
      roundTripMs: Math.round(inspected.roundTripMs),
    };
    expect(pack.records.length).toBeGreaterThan(0);

    if (name === "infinite-scroll" || name === "hacker-news") {
      const more = (await page.evaluate((r) => window.morph?.capture.loadMore(r), ref)) as
        | { ok: true; value: LoadMoreOutcome }
        | { ok: false; error: { code: string } };
      if (!more.ok) throw new Error(`load more failed: ${more.error.code}`);
      const o = more.value;
      entry.loadMore = {
        status: o.status,
        stopReason: o.stopReason,
        scrollAttempts: o.scrollAttempts,
        initialRecords: o.initialRecords,
        newRecords: o.newRecords,
        duplicatesAvoided: o.duplicatesAvoided,
        totalRecords: o.totalRecords,
        durationMs: Math.round(o.durationMs),
      };
      expect(o.scrollAttempts).toBeLessThanOrEqual(3);
      if (name === "infinite-scroll") expect(o.newRecords).toBeGreaterThan(0);
    }
    console.log(`compat ${JSON.stringify(entry)}`);
  });
