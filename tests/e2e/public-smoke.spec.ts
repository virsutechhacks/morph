import type {
  CaptureOutcome,
  CaptureUpdateEvent,
  LoadMoreOutcome,
  ObservationState,
  PageGraph,
} from "@morph/contracts";
import { modelCost } from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { inView, launch, snapshot, views } from "./helpers";

/**
 * Real public-site smoke tests. They need network access and depend on third-party sites, so
 * they run only when MORPH_PUBLIC_SMOKE=1; deterministic coverage lives in browser.spec.ts.
 */
test.skip(!process.env.MORPH_PUBLIC_SMOKE, "set MORPH_PUBLIC_SMOKE=1 to browse real sites");
test.describe.configure({ mode: "serial" });

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launch(undefined, {}, "public"));
});
test.afterAll(async () => {
  await app?.close();
});

const activeTab = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const go = async (input: string) => {
  const field = (await page.getByTestId("new-tab-input").count())
    ? page.getByTestId("new-tab-input")
    : page.getByTestId("address-field");
  await field.click();
  await field.fill(input);
  await field.press("Enter");
};

test("loads a real HTTPS site without claiming it is secure", async () => {
  await go("example.com");
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .toBe("Example Domain");
  expect((await activeTab())?.url).toBe("https://example.com/");
  await expect(page.getByTestId("insecure-indicator")).toHaveCount(0);
  await expect(page.getByText(/secure/i)).toHaveCount(0);
  expect((await views(app)).attached).toHaveLength(1);
});

test("browses Wikipedia with favicons, links and history", async () => {
  await go("https://en.wikipedia.org/wiki/Web_browser");
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .toContain("Web browser");
  await expect
    .poll(async () => (await activeTab())?.favicon, { timeout: 20_000 })
    .toMatch(/^data:image\//);
  const target = await inView<string>(
    app,
    `(() => { const a = document.querySelector('#mw-content-text p a[href*="/wiki/"]:not([href*="/wiki/Help:"]):not([href*="/wiki/File:"])'); a.click(); return a.href; })()`,
  );
  await expect.poll(async () => (await activeTab())?.url, { timeout: 20_000 }).toBe(target);
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .not.toContain("Web browser");
  await page.getByTestId("back-button").click();
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .toContain("Web browser");
});

test("searches with the default engine (Google, AD-37) from the address field", async () => {
  await go("morph browser electron");
  // Google may answer with a consent or traffic-check page; either way it carries the query.
  await expect
    .poll(async () => (await activeTab())?.url ?? "", { timeout: 20_000 })
    .toMatch(/^https:\/\/(?:www|consent)\.google\.com\//);
  // Spaces may be encoded as %20 or +, and a consent page carries the search in `continue`.
  const url = new URL((await activeTab())?.url ?? "");
  const continued = url.searchParams.get("continue");
  const query =
    url.searchParams.get("q") ?? (continued ? new URL(continued).searchParams.get("q") : null);
  expect(query).toBe("morph browser electron");
});

test("certificate errors are shown and never bypassed", async () => {
  await go("https://expired.badssl.com/");
  await expect(page.getByTestId("load-failure")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("load-failure")).toContainText("certificate");
  expect((await activeTab())?.lifecycle).toBe("failed");
  expect((await views(app)).attached).toHaveLength(0);
});

/**
 * Page capture on real, complex public pages (Phase 5). Counts and timings are attached to the
 * report so each run records what the extractor actually found.
 */
const capturePage = async (url: string, title: RegExp): Promise<PageGraph> => {
  await go(url);
  await expect
    .poll(async () => (await activeTab())?.title ?? "", { timeout: 30_000 })
    .toMatch(title);
  await expect.poll(async () => (await activeTab())?.lifecycle, { timeout: 30_000 }).toBe("ready");
  // Let late layout settle; capture reads what is rendered now.
  await page.waitForTimeout(1500);
  return captureCurrent();
};

/** Captures the active tab's current document without navigating. */
const captureCurrent = async (): Promise<PageGraph> => {
  const tab = await activeTab();
  const result = (await page.evaluate((request) => window.morph?.capture.page(request), {
    tabId: tab?.id ?? "",
    pageInstanceId: tab?.pageInstanceId ?? 0,
  })) as { ok: true; value: CaptureOutcome } | { ok: false; error: { code: string } };
  if (!result.ok) throw new Error(`capture failed: ${result.error.code}`);
  if (result.value.status !== "captured")
    throw new Error(`not captured: ${result.value.reasons.join(", ")}`);
  const graph = result.value.graph;
  const { counts } = graph.coverage;
  const summary = {
    url: graph.source.url,
    pageType: graph.pageType,
    coverage: [graph.coverage.status, ...graph.coverage.reasons].join(" "),
    blocks: counts.blocks,
    headings: counts.headings,
    paragraphs: counts.paragraphs,
    lists: counts.lists,
    tables: counts.tables,
    code: counts.code,
    datasets: counts.datasets,
    records: counts.records,
    extractMs: Math.round(graph.timings.extractMs),
    totalMs: Math.round(graph.timings.totalMs),
  };
  test.info().annotations.push({ type: "capture", description: JSON.stringify(summary) });
  console.log(`capture ${JSON.stringify(summary)}`);
  expect(graph.timings.totalMs).toBeLessThanOrEqual(graph.timings.budgetMs);
  return graph;
};

test("captures a Wikipedia article", async () => {
  const graph = await capturePage("https://en.wikipedia.org/wiki/Web_browser", /Web browser/);
  expect(graph.pageType).toBe("article");
  expect(graph.coverage.counts.headings).toBeGreaterThan(5);
  expect(graph.coverage.counts.paragraphs).toBeGreaterThan(15);
  expect(graph.blocks.find((b) => b.kind === "heading")).toMatchObject({ text: "Web browser" });
});

test("captures a GitHub repository page", async () => {
  const graph = await capturePage("https://github.com/electron/electron", /electron/i);
  expect(graph.coverage.counts.headings).toBeGreaterThan(3);
  expect(graph.coverage.counts.paragraphs).toBeGreaterThan(5);
  // The file listing is a table or a dataset of rows; the README has code blocks.
  expect(graph.coverage.counts.tables + graph.coverage.counts.datasets).toBeGreaterThan(0);
});

test("captures the Hacker News front page as records", async () => {
  const graph = await capturePage("https://news.ycombinator.com/", /Hacker News/);
  expect(graph.pageType).toBe("listing");
  const stories = graph.blocks.find((b) => b.kind === "dataset" && b.records.length >= 20);
  expect(stories?.kind).toBe("dataset");
  if (stories?.kind === "dataset") {
    expect(stories.records.every((r) => r.url !== null && r.title)).toBe(true);
    expect(new Set(stories.records.map((r) => r.key)).size).toBe(stories.records.length);
  }
});

test("captures a documentation page with tables, code and stable evidence", async () => {
  const url = "https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/table";
  const graph = await capturePage(url, /table/i);
  expect(graph.coverage.counts.headings).toBeGreaterThan(5);
  expect(graph.coverage.counts.code).toBeGreaterThan(3);
  expect(graph.coverage.counts.tables).toBeGreaterThan(0);
  // The same document captured again keeps every piece of evidence (a reload is a new document).
  const again = await captureCurrent();
  expect(again.source.captureRevision).toBe(graph.source.captureRevision + 1);
  expect(again.blocks.map((b) => b.id)).toEqual(graph.blocks.map((b) => b.id));
  expect(again.blocks.map((b) => b.logicalId)).toEqual(graph.blocks.map((b) => b.logicalId));
});

/**
 * Phase 6 dynamic public-site smoke tests: bounded incremental scroll loading and idle mutation
 * observation on real eligible public webpages.
 */
const loadMoreCurrent = async (): Promise<LoadMoreOutcome> => {
  const tab = await activeTab();
  const result = (await page.evaluate((request) => window.morph?.capture.loadMore(request), {
    tabId: tab?.id ?? "",
    pageInstanceId: tab?.pageInstanceId ?? 0,
  })) as { ok: true; value: LoadMoreOutcome } | { ok: false; error: { code: string } };
  if (!result.ok) throw new Error(`loadMore failed: ${result.error.code}`);
  const o = result.value;
  const summary = {
    url: o.graph?.source.url ?? tab?.url ?? "",
    status: o.status,
    stopReason: o.stopReason,
    scrollTarget: o.scrollTarget,
    scrollAttempts: o.scrollAttempts,
    initialRecords: o.initialRecords,
    newRecords: o.newRecords,
    updatedRecords: o.updatedRecords,
    duplicatesAvoided: o.duplicatesAvoided,
    previouslyObservedRecords: o.previouslyObservedRecords,
    totalRecords: o.totalRecords,
    durationMs: Math.round(o.durationMs),
    captureMs: o.graph ? Math.round(o.graph.timings.totalMs) : null,
  };
  test.info().annotations.push({ type: "load-more", description: JSON.stringify(summary) });
  console.log(`load-more ${JSON.stringify(summary)}`);
  return o;
};

test("idle observation on a real page produces zero continuous captures", async () => {
  await capturePage(
    "https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/table",
    /table/i,
  );
  const tab = await activeTab();
  await page.evaluate(() => {
    const w = window as unknown as {
      __smokeEvents?: CaptureUpdateEvent[];
      __smokeUnsub?: (() => void) | undefined;
    };
    w.__smokeEvents = [];
    w.__smokeUnsub?.();
    w.__smokeUnsub = window.morph?.capture.onUpdated((e) => w.__smokeEvents?.push(e));
  });
  const obs = (await page.evaluate((req) => window.morph?.capture.observe(req), {
    tabId: tab?.id ?? "",
    pageInstanceId: tab?.pageInstanceId ?? 0,
    enabled: true,
  })) as { ok: true; value: ObservationState } | { ok: false; error: { code: string } };
  expect(obs.ok && obs.value.active).toBe(true);
  await page.waitForTimeout(2500);
  const stopped = (await page.evaluate((req) => window.morph?.capture.observe(req), {
    tabId: tab?.id ?? "",
    pageInstanceId: tab?.pageInstanceId ?? 0,
    enabled: false,
  })) as { ok: true; value: ObservationState } | { ok: false; error: { code: string } };
  const events = await page.evaluate(() => {
    const w = window as unknown as {
      __smokeEvents?: CaptureUpdateEvent[];
      __smokeUnsub?: (() => void) | undefined;
    };
    w.__smokeUnsub?.();
    return w.__smokeEvents ?? [];
  });
  const idleCaptures = events.filter((e) => e.kind === "mutation-captured").length;
  console.log(
    `idle-observation ${JSON.stringify({
      url: tab?.url,
      windowMs: 2500,
      idleCaptures,
      ignoredMutations: stopped.ok ? stopped.value.ignoredMutations : 0,
    })}`,
  );
  expect(idleCaptures).toBe(0);
});

test("bounded incremental scroll smoke on real public dynamic pages", async () => {
  // 1. Live infinite-scroll public feed (quotes.toscrape.com/scroll appends 10 quotes per scroll)
  await capturePage("https://quotes.toscrape.com/scroll", /Quotes to Scrape/i);
  const quotesOutcome = await loadMoreCurrent();
  expect(quotesOutcome.scrollAttempts).toBe(3);
  expect(quotesOutcome.initialRecords).toBeGreaterThanOrEqual(8);
  expect(quotesOutcome.newRecords).toBeGreaterThanOrEqual(10);
  expect(quotesOutcome.updatedRecords).toBe(0);
  expect(quotesOutcome.totalRecords).toBe(quotesOutcome.initialRecords + quotesOutcome.newRecords);
  expect(quotesOutcome.durationMs).toBeLessThanOrEqual(10_500);
  expect(["exhausted", "complete"]).toContain(quotesOutcome.status);
  if (quotesOutcome.graph) {
    expect(quotesOutcome.graph.timings.totalMs).toBeLessThanOrEqual(500);
    const ds = quotesOutcome.graph.blocks.find((b) => b.kind === "dataset");
    if (ds?.kind === "dataset") {
      expect(new Set(ds.records.map((r) => r.logicalId)).size).toBe(ds.records.length);
    }
  }

  // 2. Dynamic infinite-scroll developer feed (dev.to JavaScript tag listing)
  await capturePage("https://dev.to/t/javascript", /JavaScript|DEV/i);
  const devOutcome = await loadMoreCurrent();
  expect(devOutcome.scrollAttempts).toBeLessThanOrEqual(3);
  expect(devOutcome.durationMs).toBeLessThanOrEqual(10_500);
  expect(["complete", "partial", "exhausted"]).toContain(devOutcome.status);
  if (devOutcome.graph) {
    expect(devOutcome.graph.timings.totalMs).toBeLessThanOrEqual(500);
  }

  // 3. Finite public listing (Hacker News): stops cleanly without duplicating stories
  await capturePage("https://news.ycombinator.com/", /Hacker News/);
  const hnOutcome = await loadMoreCurrent();
  expect(hnOutcome.scrollAttempts).toBeLessThanOrEqual(3);
  expect(hnOutcome.initialRecords).toBeGreaterThanOrEqual(20);
  expect(hnOutcome.newRecords).toBe(0);
  expect(hnOutcome.totalRecords).toBe(hnOutcome.initialRecords);
  expect(["partial", "complete"]).toContain(hnOutcome.status);

  // 4. GitHub releases page: bounded scroll without spurious duplicates
  await capturePage("https://github.com/electron/electron/releases", /Releases.*electron/i);
  const ghOutcome = await loadMoreCurrent();
  expect(ghOutcome.scrollAttempts).toBeLessThanOrEqual(3);
  expect(["complete", "partial", "exhausted"]).toContain(ghOutcome.status);
  if (ghOutcome.graph) {
    expect(ghOutcome.graph.timings.totalMs).toBeLessThanOrEqual(500);
  }
});

test("packs four explicitly captured public sources and measures main-thread responsiveness", async () => {
  const pins: import("@morph/contracts").SnapshotKey[] = [];
  const cases = [
    ["https://en.wikipedia.org/wiki/Web_browser", /Web browser/, "browser web"],
    ["https://github.com/electron/electron", /electron/i, "electron desktop"],
    ["https://news.ycombinator.com/", /Hacker News/, "points comments"],
    [
      "https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/table",
      /table/i,
      "HTML table",
    ],
  ] as const;
  const measure = async (sources: typeof pins, objective: string, writeMs?: number) => {
    const result = await page.evaluate((req) => window.morph?.context.inspect(req), {
      sources,
      objective,
    });
    if (!result?.ok) throw new Error(result?.error.code ?? "Missing context result");
    const { pack, search, searchMs, assemblyMs } = result.value;
    expect(pack.records.length).toBeGreaterThan(0);
    // Pack v2 (P14D): the estimate counts model-visible bytes; the local pack is bounded apart.
    expect(pack.estimatedTokens).toBe(modelCost(pack));
    expect(pack.localBytes).toBe(Buffer.byteLength(JSON.stringify(pack)));
    expect(pack.estimatedTokens).toBeLessThanOrEqual(sources.length === 1 ? 12000 : 24000);
    expect(new Set(pack.records.map((r) => r.reference.snapshotId))).toEqual(
      new Set(sources.map((s) => s.snapshotId)),
    );
    console.log(
      "context",
      JSON.stringify({
        objective,
        writeMs,
        searchMs,
        assemblyMs,
        hits: search.map((s) => s.hits.length),
        selected: sources.map(
          (s) => pack.records.filter((r) => r.reference.snapshotId === s.snapshotId).length,
        ),
        top: pack.records.find((r) => r.rank === 1)?.kind,
        estimate: pack.estimatedTokens,
        truncated: pack.truncated,
      }),
    );
  };
  for (const [url, title, objective] of cases) {
    const opened = await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      url,
    );
    if (!opened?.ok) throw new Error("Cannot open public page");
    await expect
      .poll(async () => (await activeTab())?.title ?? "", { timeout: 30000 })
      .toMatch(title);
    await expect.poll(async () => (await activeTab())?.lifecycle, { timeout: 30000 }).toBe("ready");
    await page.waitForTimeout(1500);
    await app.evaluate(() => {
      const state = { last: performance.now(), max: 0, ticks: 0 };
      const timer = setInterval(() => {
        const now = performance.now();
        state.max = Math.max(state.max, now - state.last);
        state.last = now;
        state.ticks++;
      }, 5);
      Object.assign(globalThis, {
        finishContextTiming: () => {
          clearInterval(timer);
          return {
            ticks: state.ticks,
            maxGapMs: Math.max(state.max, performance.now() - state.last),
          };
        },
      });
    });
    const graph = await captureCurrent();
    const status = await page.evaluate(() => window.morph?.context.status());
    if (!status?.ok) throw new Error("Database unavailable");
    const pin = status.value.snapshots.find((s) => s.key.captureId === graph.captureId)?.key;
    if (!pin) throw new Error("Missing current public snapshot");
    pins.push(pin);
    await measure([pin], objective, status.value.writeMs);
    const timing = await app.evaluate(() => {
      const scope = globalThis as typeof globalThis & {
        finishContextTiming?: () => { ticks: number; maxGapMs: number };
      };
      const result = scope.finishContextTiming?.();
      delete scope.finishContextTiming;
      return result;
    });
    console.log("main", JSON.stringify(timing));
    expect(timing?.ticks).toBeGreaterThan(0);
  }
  await measure(pins, "browser electron comments HTML table");
});
