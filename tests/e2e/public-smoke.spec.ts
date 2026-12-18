import type { CaptureOutcome, PageGraph } from "@morph/contracts";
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
  ({ app, page } = await launch());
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
});
