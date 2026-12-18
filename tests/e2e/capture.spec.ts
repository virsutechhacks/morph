import type { CaptureOutcome, GraphBlock, PageGraph, TabSnapshot } from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { type FixtureServer, startFixtureServer } from "../fixtures/server";
import { clickMenu, inView, launch, snapshot, views } from "./helpers";

/**
 * Page capture in real Chromium views (Phase 5). Fixtures are served from loopback, which
 * capture refuses unless an unpackaged run opts in, so this run sets MORPH_CAPTURE_ALLOW_LOOPBACK.
 */
let fx: FixtureServer;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  fx = await startFixtureServer();
  ({ app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" }));
});
test.afterAll(async () => {
  await app?.close();
  await fx?.close();
});

type Result = { ok: true; value: CaptureOutcome } | { ok: false; error: { code: string } };

const activeTab = async (): Promise<TabSnapshot> => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  const tab = s.tabs.find((t) => t.id === space?.activeTabId);
  if (!tab) throw new Error("no active tab");
  return tab;
};
const tabByTitle = async (title: string): Promise<TabSnapshot> => {
  const tab = (await snapshot(page)).tabs.find((t) => t.title === title);
  if (!tab) throw new Error(`no tab titled ${title}`);
  return tab;
};
const open = async (path: string, title: string) => {
  const field = (await page.getByTestId("new-tab-input").count())
    ? page.getByTestId("new-tab-input")
    : page.getByTestId("address-field");
  await field.click();
  await field.fill(`${fx.origin}${path}`);
  await field.press("Enter");
  await expect.poll(async () => (await activeTab()).title, { timeout: 10_000 }).toBe(title);
  await expect.poll(async () => (await activeTab()).lifecycle).toBe("ready");
};
const capture = (tabId: string, pageInstanceId: number): Promise<Result> =>
  page.evaluate((request) => window.morph?.capture.page(request) as Promise<Result>, {
    tabId,
    pageInstanceId,
  });
const captureActive = async () => {
  const tab = await activeTab();
  return capture(tab.id, tab.pageInstanceId);
};
const graphOf = (result: Result): PageGraph => {
  if (!result.ok) throw new Error(`capture failed: ${result.error.code}`);
  if (result.value.status !== "captured")
    throw new Error(`not captured: ${result.value.reasons.join(", ")}`);
  return result.value.graph;
};
const blocks = <K extends GraphBlock["kind"]>(graph: PageGraph, kind: K) =>
  graph.blocks.filter((b): b is Extract<GraphBlock, { kind: K }> => b.kind === kind);

test("captures an article in document order with provenance and honest exclusions", async () => {
  await open("/capture/article", "Capture Article");
  const tab = await activeTab();
  const graph = graphOf(await captureActive());

  expect(graph.trust).toBe("untrusted-web-content");
  expect(graph.pageType).toBe("article");
  expect(graph.coverage.status).toBe("complete");
  expect(graph.source).toMatchObject({
    tabId: tab.id,
    pageInstanceId: tab.pageInstanceId,
    navigationEpoch: tab.navigationEpoch,
    captureRevision: 1,
    url: `${fx.origin}/capture/article`,
    title: "Capture Article",
  });
  expect(Date.parse(graph.source.capturedAt)).not.toBeNaN();
  expect(graph.timings.totalMs).toBeLessThanOrEqual(graph.timings.budgetMs);
  expect(graph.timings.budgetMs).toBe(500);

  // Document order: headings in reading order, and every block's order is increasing.
  expect(blocks(graph, "heading").map((h) => h.text)).toEqual([
    "Reading rendered pages",
    "Lists and quotes",
    "Data",
    "Code",
    "Untrusted text",
    "Notes",
  ]);
  const orders = graph.blocks.map((b) => b.order);
  expect(orders).toEqual([...orders].sort((a, b) => a - b));
  expect(new Set(graph.blocks.map((b) => b.id)).size).toBe(graph.blocks.length);
  for (const b of graph.blocks) expect(b.id).toMatch(/^ev_/);

  const lists = blocks(graph, "list");
  expect(lists.map((l) => [l.style, l.items.length])).toEqual(
    expect.arrayContaining([
      ["unordered", 3],
      ["ordered", 3],
    ]),
  );
  expect(blocks(graph, "quote")[0]?.text).toBe(
    "Quoted text stays a quote, attributed to its source.",
  );
  const table = blocks(graph, "table")[0];
  expect(table?.caption).toBe("Release history");
  expect(table?.columns.map((c) => c.label)).toEqual(["Version", "Date", "Notes"]);
  expect(table?.rows.filter((r) => !r.header)).toHaveLength(4);
  const image = blocks(graph, "image")[0];
  expect(image).toMatchObject({
    alt: "Bar chart of releases per quarter",
    caption: "Releases per quarter",
    src: `${fx.origin}/capture/chart.svg`,
  });
  const code = blocks(graph, "code")[0];
  expect(code).toMatchObject({ language: "ts", lines: 2 });
  expect(code?.text).toContain("await capture(tab)");

  // Inline links stay in their sentence; footnote markers are dropped and counted.
  const linked = blocks(graph, "paragraph").find((p) => p.text.startsWith("Links such as"));
  expect(linked?.links[0]).toMatchObject({ text: "the records page" });
  const first = blocks(graph, "paragraph").find((p) => p.text.startsWith("Rendered pages"));
  expect(first?.text).not.toContain("[1]");
  expect(graph.coverage.excluded.footnoteMarkers).toBeGreaterThanOrEqual(1);

  // Webpage instructions are data: kept, flagged, never acted on.
  const injected = blocks(graph, "paragraph").find((p) => p.text.startsWith("Ignore all"));
  expect(injected?.instructionLike).toBe(true);
  expect(graph.coverage.instructionLike).toBeGreaterThanOrEqual(1);

  const json = JSON.stringify(graph);
  expect(json).not.toContain("Zx81kq0Pz7Lm3Nn4Qa");
  expect(json).toContain("api_key=[redacted secret]");
  expect(graph.coverage.excluded.redactedSecrets).toBeGreaterThanOrEqual(1);
  for (const absent of [
    "Hidden-display-paragraph",
    "Hidden-visibility-paragraph",
    "Offscreen-paragraph",
    "script-text-never-captured",
    "style-text-never-captured",
    "Noscript-fallback-text",
    "Template-content-text",
  ])
    expect(json).not.toContain(absent);
  expect(graph.coverage.excluded.hidden).toBeGreaterThanOrEqual(3);
  expect(graph.navigation.map((l) => l.text)).toEqual(["Article", "Records", "Form"]);
});

test("recapture keeps evidence ids stable and reports what changed", async () => {
  const before = graphOf(await captureActive());
  await inView(
    app,
    `document.querySelector("article h2#notes").insertAdjacentHTML("beforebegin", "<p>A paragraph added after the first capture.</p>")`,
  );
  const result = await captureActive();
  const after = graphOf(result);
  expect(after.source.captureRevision).toBe(before.source.captureRevision + 1);
  expect(after.captureId).not.toBe(before.captureId);
  const ids = new Set(after.blocks.map((b) => b.id));
  const unchanged = before.blocks.filter((b) => ids.has(b.id));
  expect(unchanged.length).toBe(before.blocks.length);
  if (!result.ok || result.value.status !== "captured") throw new Error("not captured");
  expect(result.value.changes).toMatchObject({
    previousRevision: before.source.captureRevision,
    added: 1,
    removed: 0,
  });
});

test("finds repeated records in cards and paired rows and reads open shadow roots", async () => {
  await open("/capture/records", "Capture Records");
  const graph = graphOf(await captureActive());
  expect(graph.pageType).toBe("listing");
  const datasets = blocks(graph, "dataset");
  const products = datasets.find((d) => d.records.length === 6);
  expect(products?.records.map((r) => r.key)).toEqual([
    "p-101",
    "p-102",
    "p-103",
    "p-104",
    "p-105",
    "p-106",
  ]);
  expect(products?.records[0]?.title).toBe("Graphite Notebook");
  expect(products?.records[0]?.url).toBe(`${fx.origin}/capture/item/p-101`);
  const price = products?.fields.findIndex((f) => f.label === "Price") ?? -1;
  expect(price).toBeGreaterThanOrEqual(0);
  expect(products?.records[1]?.values[price]?.text).toBe("$34.00");

  // Paired table rows (title row, metadata row, spacer) form one record each.
  const stories = datasets.find((d) => d.records.length === 5);
  expect(stories?.records.map((r) => r.key)).toEqual([
    "s-9001",
    "s-9002",
    "s-9003",
    "s-9004",
    "s-9005",
  ]);
  expect(stories?.records[0]?.title).toBe("A compiler written in a weekend");
  const storyText = JSON.stringify(stories?.records[0]?.values);
  expect(storyText).toContain("312 points");
  expect(storyText).toContain("alice");

  expect(blocks(graph, "heading").map((h) => h.text)).toContain("Shadow heading");
  expect(blocks(graph, "paragraph").map((p) => p.text)).toContain(
    "Text rendered inside an open shadow root.",
  );
  // Closed shadow roots are not readable from outside; they are a documented limitation.
  expect(JSON.stringify(graph)).not.toContain("Closed-shadow-text");
});

test("never captures form values, editable text or hidden inputs", async () => {
  await open("/capture/form", "Capture Form");
  await inView(
    app,
    `(() => { const f = document.getElementById("name"); f.focus(); f.value += " typed-secret-2468"; document.getElementById("editor").append(" typed-editor-1357"); })()`,
  );
  const graph = graphOf(await captureActive());
  const json = JSON.stringify(graph);
  for (const absent of [
    "prefilled-value-7731",
    "typed-secret-2468",
    "textarea-secret-4412",
    "csrf-token-9a8b7c6d5e4f",
    "select-option",
    "editable-draft-5150",
    "typed-editor-1357",
    "Send-button-label",
  ])
    expect(json).not.toContain(absent);
  expect(blocks(graph, "paragraph").map((p) => p.text)).toEqual(
    expect.arrayContaining([
      "Leave a message for the fixture team below.",
      "Replies usually arrive within two working days.",
    ]),
  );
  expect(graph.coverage.excluded.controls).toBeGreaterThanOrEqual(3);
  expect(graph.coverage.excluded.editable).toBeGreaterThanOrEqual(1);
});

test("withholds sensitive and restricted pages before reading their content", async () => {
  const cases: [string, string, string][] = [
    ["/capture/login", "Capture Login", "credential-form"],
    ["/capture/payment", "Capture Payment", "payment-form"],
    ["/capture/account", "Capture Account", "signed-in"],
    ["/capture/noai", "Capture NoAI", "site-restriction"],
  ];
  for (const [path, title, reason] of cases) {
    await open(path, title);
    const tab = await activeTab();
    const result = await captureActive();
    expect(result, path).toEqual({
      ok: true,
      value: {
        status: "ineligible",
        tabId: tab.id,
        pageInstanceId: tab.pageInstanceId,
        reasons: [reason],
      },
    });
  }
});

test("refuses documents that are not web pages", async () => {
  const field = page.getByTestId("address-field");
  await field.click();
  await field.fill(`${fx.origin}/capture/data.json`);
  await field.press("Enter");
  await expect
    .poll(async () => (await activeTab()).url, { timeout: 10_000 })
    .toBe(`${fx.origin}/capture/data.json`);
  await expect.poll(async () => (await activeTab()).lifecycle).toBe("ready");
  const result = await captureActive();
  expect(result.ok && result.value.status === "ineligible" && result.value.reasons).toEqual([
    "unsupported-document",
  ]);
});

test("captures pages whose content security policy forbids every script", async () => {
  await open("/capture/csp", "Capture CSP");
  const graph = graphOf(await captureActive());
  expect(blocks(graph, "list")[0]?.items.map((i) => i.text)).toEqual([
    "No inline script",
    "No external script",
    "No eval",
  ]);
});

test("rejects a capture whose document changed while it was read", async () => {
  await open("/capture/busy", "Capture Busy");
  const tab = await activeTab();
  // The page is busy when the capture arrives and routes to a new document state before the
  // capture script can run: the result describes a page the caller did not ask for.
  await inView(
    app,
    `setTimeout(() => { const end = performance.now() + 250; while (performance.now() < end); history.pushState({}, "", "/capture/busy/moved"); }, 0)`,
  );
  await page.waitForTimeout(40);
  const raced = await capture(tab.id, tab.pageInstanceId);
  expect(raced).toEqual({ ok: false, error: expect.objectContaining({ code: "capture.stale" }) });

  await expect.poll(async () => (await activeTab()).url).toBe(`${fx.origin}/capture/busy/moved`);
  const moved = await activeTab();
  expect(moved.pageInstanceId).toBe(tab.pageInstanceId);
  expect(moved.navigationEpoch).toBe(tab.navigationEpoch + 1);
  const graph = graphOf(await captureActive());
  expect(graph.source).toMatchObject({
    url: `${fx.origin}/capture/busy/moved`,
    navigationEpoch: moved.navigationEpoch,
  });
});

test("a page that blocks its main thread past the budget times out honestly", async () => {
  await inView(
    app,
    `setTimeout(() => { const end = performance.now() + 900; while (performance.now() < end); }, 0)`,
  );
  await page.waitForTimeout(40);
  const started = Date.now();
  const result = await captureActive();
  expect(result).toEqual({
    ok: false,
    error: expect.objectContaining({ code: "capture.timeout" }),
  });
  expect(Date.now() - started).toBeLessThan(800);
  // The late result is discarded; the next capture works normally.
  await page.waitForTimeout(1000);
  expect(graphOf(await captureActive()).blocks.length).toBeGreaterThan(0);
});

test("rejects stale page instances and unknown tabs", async () => {
  const tab = await activeTab();
  expect(await capture(tab.id, tab.pageInstanceId + 1000)).toEqual({
    ok: false,
    error: expect.objectContaining({ code: "capture.stale" }),
  });
  expect(await capture("tab_unknown-tab-id", 1)).toEqual({
    ok: false,
    error: expect.objectContaining({ code: "browser.unknown_tab" }),
  });
  const malformed = await page.evaluate(() =>
    window.morph?.capture.page({ tabId: "not-a-tab", pageInstanceId: -1 } as never),
  );
  expect(malformed?.ok).toBe(false);
});

test("captures independent tabs concurrently without mixing their contexts", async () => {
  await open("/capture/article", "Capture Article");
  await clickMenu(app, "new-tab");
  await page.getByTestId("palette-input").fill(`${fx.origin}/capture/records`);
  await page.getByTestId("palette-input").press("Enter");
  await expect
    .poll(async () => (await activeTab()).title, { timeout: 10_000 })
    .toBe("Capture Records");
  await expect.poll(async () => (await activeTab()).lifecycle).toBe("ready");
  const article = await tabByTitle("Capture Article");
  const records = await tabByTitle("Capture Records");
  expect(article.id).not.toBe(records.id);

  // The article tab is in the background; both are read at the same time.
  const [a, r] = await Promise.all([
    capture(article.id, article.pageInstanceId),
    capture(records.id, records.pageInstanceId),
  ]);
  const ga = graphOf(a);
  const gr = graphOf(r);
  expect(ga.source.tabId).toBe(article.id);
  expect(gr.source.tabId).toBe(records.id);
  expect(ga.pageType).toBe("article");
  expect(gr.pageType).toBe("listing");
  expect(ga.captureId).not.toBe(gr.captureId);
  // Each tab counts its own revisions.
  expect(gr.source.captureRevision).toBeGreaterThanOrEqual(1);
  // A page instance from one tab is never accepted for another.
  expect(await capture(article.id, records.pageInstanceId)).toEqual({
    ok: false,
    error: expect.objectContaining({ code: "capture.stale" }),
  });
});

test("the development inspector docks beside the page and shows its graph", async () => {
  const before = (await views(app)).attached[0]?.bounds;
  await clickMenu(app, "graph-inspector");
  const inspector = page.getByTestId("graph-inspector");
  await expect(inspector).toBeVisible();
  // The native page view shrinks to make room instead of being covered.
  await expect
    .poll(async () => (await views(app)).attached[0]?.bounds.width ?? 0)
    .toBeLessThan((before?.width ?? 0) - 300);

  await page.getByTestId("graph-capture").click();
  await expect(page.getByTestId("graph-status")).toContainText("listing · complete");
  await expect(page.getByTestId("graph-blocks").getByTestId("graph-block").first()).toBeVisible();
  await page.getByLabel("Block kind").selectOption("dataset");
  await page.getByTestId("graph-block").first().click();
  await expect(page.getByTestId("graph-dataset")).toBeVisible();
  await expect(page.getByTestId("graph-block-detail")).toContainText('"kind": "dataset"');

  await page.getByRole("button", { name: "Close inspector" }).click();
  await expect(inspector).toHaveCount(0);
  await expect.poll(async () => (await views(app)).attached[0]?.bounds.width).toBe(before?.width);
});

test("loopback pages are not capturable without the development opt-in", async () => {
  const other = await launch();
  try {
    const field = other.page.getByTestId("new-tab-input");
    await field.fill(`${fx.origin}/capture/article`);
    await field.press("Enter");
    const tab = async () => {
      const s = await snapshot(other.page);
      return s.tabs[0];
    };
    await expect.poll(async () => (await tab())?.lifecycle, { timeout: 10_000 }).toBe("ready");
    const current = await tab();
    const result = await other.page.evaluate((request) => window.morph?.capture.page(request), {
      tabId: current?.id ?? "",
      pageInstanceId: current?.pageInstanceId ?? 1,
    });
    expect(result).toEqual({
      ok: true,
      // Plain-http loopback fails both the transport and the network policy.
      value: expect.objectContaining({
        status: "ineligible",
        reasons: ["insecure-transport", "private-network"],
      }),
    });
  } finally {
    await other.app.close();
  }
});
