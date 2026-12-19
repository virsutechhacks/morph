import type {
  CaptureOutcome,
  CaptureUpdateEvent,
  GraphBlock,
  LoadMoreOutcome,
  ObservationState,
  PageGraph,
  TabSnapshot,
} from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { type FixtureServer, startFixtureServer } from "../fixtures/server";
import { clickMenu, inView, launch, snapshot } from "./helpers";

/**
 * Phase 6 deterministic E2E tests in real Chromium views:
 * dynamic DOM observation, burst coalescing, decorative-animation filtering, logical identity &
 * evidence versioning, recycled virtualized DOM nodes, nested & document infinite scroll,
 * budget exhaustion, cancellation, SPA/navigation/close races, concurrent tabs, security,
 * and dev inspector controls.
 */
let fx: FixtureServer;
let app: ElectronApplication;
let page: Page;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  fx = await startFixtureServer();
  ({ app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" }));
  await page.evaluate(() => {
    const w = window as unknown as {
      __phase6Events?: CaptureUpdateEvent[];
      __phase6Unsub?: (() => void) | undefined;
    };
    w.__phase6Events = [];
    w.__phase6Unsub = window.morph?.capture.onUpdated((event) => {
      w.__phase6Events?.push(event);
    });
  });
});

test.afterAll(async () => {
  await page
    ?.evaluate(() => {
      const w = window as unknown as { __phase6Unsub?: () => void };
      w.__phase6Unsub?.();
    })
    .catch(() => {});
  await app?.close();
  await fx?.close();
});

type CaptureRes = { ok: true; value: CaptureOutcome } | { ok: false; error: { code: string } };
type ObserveRes = { ok: true; value: ObservationState } | { ok: false; error: { code: string } };
type LoadMoreRes = { ok: true; value: LoadMoreOutcome } | { ok: false; error: { code: string } };

const activeTab = async (): Promise<TabSnapshot> => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  const tab = s.tabs.find((t) => t.id === space?.activeTabId);
  if (!tab) throw new Error("no active tab");
  return tab;
};

const clearEvents = () =>
  page.evaluate(() => {
    (window as unknown as { __phase6Events: CaptureUpdateEvent[] }).__phase6Events = [];
  });

const collectedEvents = (): Promise<CaptureUpdateEvent[]> =>
  page.evaluate(
    () => (window as unknown as { __phase6Events: CaptureUpdateEvent[] }).__phase6Events,
  );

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

const capture = (tabId: string, pageInstanceId: number): Promise<CaptureRes> =>
  page.evaluate((req) => window.morph?.capture.page(req) as Promise<CaptureRes>, {
    tabId,
    pageInstanceId,
  });

const observe = (tabId: string, pageInstanceId: number, enabled: boolean): Promise<ObserveRes> =>
  page.evaluate((req) => window.morph?.capture.observe(req) as Promise<ObserveRes>, {
    tabId,
    pageInstanceId,
    enabled,
  });

const loadMore = (
  tabId: string,
  pageInstanceId: number,
  extra: Partial<{ maxAttempts: number; maxNewRecords: number; maxDurationMs: number }> = {},
): Promise<LoadMoreRes> =>
  page.evaluate((req) => window.morph?.capture.loadMore(req) as Promise<LoadMoreRes>, {
    tabId,
    pageInstanceId,
    ...extra,
  });

const cancel = (tabId: string) =>
  page.evaluate((id) => window.morph?.capture.cancel({ tabId: id }), tabId);

const execute = (command: Record<string, unknown>) =>
  page.evaluate((c) => window.morph?.browser.execute(c as never), command);

const graphOf = (result: CaptureRes): PageGraph => {
  if (!result.ok) throw new Error(`capture failed: ${result.error.code}`);
  if (result.value.status !== "captured")
    throw new Error(`ineligible: ${result.value.reasons.join(", ")}`);
  return result.value.graph;
};

async function indexed(graph: PageGraph, objective: string) {
  const result = await page.evaluate(
    async ({ captureId, objective }) => {
      const db = await window.morph?.context.status();
      const key = db?.ok && db.value.snapshots.find((s) => s.key.captureId === captureId)?.key;
      if (!key) throw new Error("The accepted revision was not indexed");
      return window.morph?.context.inspect({ objective, sources: [key] });
    },
    { captureId: graph.captureId, objective },
  );
  if (!result?.ok) throw new Error(result?.error.code);
  return result.value.search[0]?.hits ?? [];
}
const datasets = (graph: PageGraph) =>
  graph.blocks.filter((b): b is Extract<GraphBlock, { kind: "dataset" }> => b.kind === "dataset");

test("idle page with decorative animations triggers zero captures; delayed mutations and bursts coalesce", async () => {
  await open("/capture/dynamic", "Capture Dynamic");
  const tab = await activeTab();
  await clearEvents();

  const obs = await observe(tab.id, tab.pageInstanceId, true);
  expect(obs.ok && obs.value.active).toBe(true);
  expect(obs.ok && obs.value.observedShadowRoots).toBeGreaterThanOrEqual(1);

  // Decorative spinner mutates transform & class every 30ms; wait 1.5s and verify ZERO captures!
  await page.waitForTimeout(1500);
  const idleMutations = (await collectedEvents()).filter((e) => e.kind === "mutation-captured");
  expect(idleMutations).toHaveLength(0);

  // Now perform a burst of 20 rapid content mutations inside the tracked dataset container.
  await inView(
    app,
    `(() => {
      const feed = document.getElementById("dynamic-feed");
      const firstPrice = document.querySelector("#dyn-1 .price");
      for (let i = 1; i <= 20; i++) {
        firstPrice.textContent = "$" + (24 + i) + ".00";
      }
      const card = document.createElement("div");
      card.className = "card";
      card.id = "dyn-4";
      card.innerHTML = '<h3><a href="/capture/item/dyn-4">Camp Stove</a></h3><span class="price">$49.00</span><p class="summary">Folding titanium stove.</p>';
      feed.appendChild(card);
    })()`,
  );

  await expect
    .poll(
      async () => (await collectedEvents()).filter((e) => e.kind === "mutation-captured").length,
      { timeout: 5_000 },
    )
    .toBe(1);

  // Wait another 700ms to prove the burst produced ONLY ONE coalesced capture, not 20!
  await page.waitForTimeout(700);
  const afterBurst = (await collectedEvents()).filter((e) => e.kind === "mutation-captured");
  expect(afterBurst).toHaveLength(1);
  const evt = afterBurst[0];
  expect(evt?.kind).toBe("mutation-captured");
  if (evt?.kind === "mutation-captured" && evt.outcome.status === "captured") {
    expect(evt.mutation.captureMode).toBe("targeted");
    expect(evt.outcome.changes).toMatchObject({
      captureMode: "targeted",
      added: 1,
      changed: 1,
      removed: 0,
    });
    const ds = datasets(evt.outcome.graph)[0];
    expect(ds?.records).toHaveLength(4);
    // Updated record kept stable logicalId, incremented evidenceVersion -> 2, and preserved v1 in history!
    const updated = ds?.records.find((r) => r.key === "dyn-1");
    expect(updated?.evidenceVersion).toBe(2);
    const hits = await indexed(evt.outcome.graph, "Solar");
    expect(hits.find((h) => h.reference.logicalId === updated?.logicalId)).toMatchObject({
      reference: { evidenceVersion: 2, evidenceId: updated?.id },
      previousEvidenceId: updated?.previousEvidenceId,
      text: expect.stringContaining("$44.00"),
    });
    expect(updated?.previousEvidenceId).toMatch(/^ev_/);
    expect(evt.outcome.graph.historicalEvidence.length).toBeGreaterThanOrEqual(1);
  }

  // Open shadow root mutation + lazy hidden reveal are detected cleanly.
  await inView(
    app,
    `(() => {
      const host = document.getElementById("dynamic-shadow");
      host.shadowRoot.getElementById("shadow-status").textContent = "Updated shadow content now visible.";
      document.getElementById("lazy-panel").style.display = "block";
    })()`,
  );
  await expect
    .poll(
      async () => (await collectedEvents()).filter((e) => e.kind === "mutation-captured").length,
      { timeout: 5_000 },
    )
    .toBe(2);
  const secondEvt = (await collectedEvents()).filter((e) => e.kind === "mutation-captured")[1];
  if (secondEvt?.kind === "mutation-captured" && secondEvt.outcome.status === "captured") {
    const json = JSON.stringify(secondEvt.outcome.graph);
    expect(json).toContain("Updated shadow content now visible.");
    expect(json).toContain("Lazy-loaded release notes revealed on demand.");
  }

  // Removed and reinserted record preserves logicalId without duplicating!
  const beforeRemove = graphOf(await capture(tab.id, tab.pageInstanceId));
  const dyn2Logical = datasets(beforeRemove)[0]?.records.find((r) => r.key === "dyn-2")?.logicalId;
  expect(dyn2Logical).toMatch(/^lg_/);

  await inView(
    app,
    `(() => {
      const el = document.getElementById("dyn-2");
      window.__detachedDyn2 = el;
      el.remove();
    })()`,
  );
  const removedGraph = graphOf(await capture(tab.id, tab.pageInstanceId));
  expect(
    (await indexed(removedGraph, "Bottle")).some((h) => h.reference.logicalId === dyn2Logical),
  ).toBe(false);
  expect(datasets(removedGraph)[0]?.records.find((r) => r.key === "dyn-2")).toBeUndefined();
  expect(
    removedGraph.historicalEvidence.some(
      (h) => h.logicalId === dyn2Logical && h.reason === "removed",
    ),
  ).toBe(true);

  await inView(app, `document.getElementById("dynamic-feed").appendChild(window.__detachedDyn2)`);
  const reinsertedGraph = graphOf(await capture(tab.id, tab.pageInstanceId));
  const restored = datasets(reinsertedGraph)[0]?.records.find((r) => r.key === "dyn-2");
  expect(restored?.logicalId).toBe(dyn2Logical);

  // Duplicate identical records stay distinct and never merge.
  await inView(
    app,
    `(() => {
      const feed = document.getElementById("dynamic-feed");
      for (let i = 0; i < 2; i++) {
        const dup = document.createElement("div");
        dup.className = "card";
        dup.innerHTML = '<h3>Duplicate Bottle</h3><span class="price">$19.00</span><p class="summary">Identical card text.</p>';
        feed.appendChild(dup);
      }
    })()`,
  );
  const dupGraph = graphOf(await capture(tab.id, tab.pageInstanceId));
  const dupRecords =
    datasets(dupGraph)[0]?.records.filter((r) => r.title === "Duplicate Bottle") ?? [];
  expect(dupRecords).toHaveLength(2);
  expect(dupRecords[0]?.logicalId).not.toBe(dupRecords[1]?.logicalId);
  expect(dupRecords[1]?.duplicateOf).toBe(dupRecords[0]?.id);

  // SPA route change stops active observation cleanly.
  await inView(app, `history.pushState({}, "", "/capture/dynamic/spa-next")`);
  await expect
    .poll(
      async () =>
        (await collectedEvents()).some(
          (e) =>
            e.kind === "observation-changed" &&
            !e.state.active &&
            e.state.stopReason === "navigated",
        ),
      { timeout: 5_000 },
    )
    .toBe(true);
});

test("dynamically injected credential field during observation stops observation as ineligible", async () => {
  await open("/capture/dynamic", "Capture Dynamic");
  const tab = await activeTab();
  await clearEvents();
  const obs = await observe(tab.id, tab.pageInstanceId, true);
  expect(obs.ok && obs.value.active).toBe(true);

  await inView(
    app,
    `document.querySelector("main").insertAdjacentHTML("beforeend", '<form><input type="password" name="pw"></form>')`,
  );
  await expect
    .poll(
      async () =>
        (await collectedEvents()).some(
          (e) =>
            e.kind === "observation-changed" &&
            !e.state.active &&
            e.state.stopReason === "ineligible",
        ),
      { timeout: 5_000 },
    )
    .toBe(true);
  const db = await page.evaluate(() => window.morph?.context.status());
  if (!db?.ok) throw new Error("Index unavailable");
  expect(db.value.snapshots.some((s) => s.key.tabId === tab.id)).toBe(false);
});

test("recycled virtualized DOM nodes retain previously-observed records with zero duplicates on scroll-back", async () => {
  await open("/capture/virtualized", "Capture Virtualized");
  const tab = await activeTab();

  const initial = graphOf(await capture(tab.id, tab.pageInstanceId));
  expect(initial.coverage.status).toBe("partial");
  expect(initial.coverage.reasons).toContain("virtualized");
  const ds0 = datasets(initial)[0];
  expect(ds0?.virtualized).toBe(true);
  expect(ds0?.records).toHaveLength(8);
  expect(ds0?.declaredTotalRecords).toBe(30);
  const item1Logical = ds0?.records[0]?.logicalId;

  // Use bounded loadMore on the nested virtualized scroller!
  const loaded = await loadMore(tab.id, tab.pageInstanceId);
  expect(loaded.ok).toBe(true);
  if (!loaded.ok) throw new Error(loaded.error.code);
  expect(loaded.value.scrollTarget).toBe("nested-container");
  expect(loaded.value.scrollAttempts).toBe(3);
  expect(loaded.value.status).toBe("exhausted");
  expect(loaded.value.stopReason).toBe("max-attempts");
  expect(loaded.value.newRecords).toBeGreaterThan(0);
  expect(loaded.value.previouslyObservedRecords).toBeGreaterThan(0);
  expect(loaded.value.totalRecords).toBeGreaterThan(8);

  const afterDown = loaded.value.graph;
  expect(afterDown).not.toBeNull();
  const dsDown = afterDown ? datasets(afterDown)[0] : undefined;
  const totalAfterDown = dsDown?.records.length ?? 0;
  // Item 1 was scrolled out of the 8-node recycled DOM pool -> retained as previously-observed!
  const item1AfterDown = dsDown?.records.find((r) => r.logicalId === item1Logical);
  expect(item1AfterDown?.presence).toBe("previously-observed");
  if (!afterDown || !item1AfterDown?.title) throw new Error("Missing virtual row");
  const hits = await indexed(afterDown, item1AfterDown.title);
  expect(hits.find((h) => h.reference.logicalId === item1Logical)?.reference.presence).toBe(
    "previously-observed",
  );

  // Scroll ALL THE WAY BACK TO TOP so the 8 recycled DOM nodes show items 1..8 again -> ZERO duplicates!
  await inView(app, `document.getElementById("v-scroller").scrollTop = 0`);
  await page.waitForTimeout(150);
  const afterBack = await capture(tab.id, tab.pageInstanceId);
  const gBack = graphOf(afterBack);
  const dsBack = datasets(gBack)[0];
  expect(dsBack?.records).toHaveLength(totalAfterDown);
  const item1Back = dsBack?.records.find((r) => r.logicalId === item1Logical);
  expect(item1Back?.presence).toBe("present");
  expect(new Set(dsBack?.records.map((r) => r.logicalId)).size).toBe(totalAfterDown);
  if (afterBack.ok && afterBack.value.status === "captured") {
    expect(afterBack.value.changes?.added).toBe(0);
    expect(afterBack.value.changes?.duplicatesAvoided).toBeGreaterThan(0);
  }
});

test("infinite-scroll loading detects end-of-content on document and nested containers", async () => {
  await open("/capture/infinite", "Capture Infinite");
  const tab = await activeTab();
  const docRes = await loadMore(tab.id, tab.pageInstanceId);
  expect(docRes.ok).toBe(true);
  if (!docRes.ok) throw new Error(docRes.error.code);
  expect(docRes.value).toMatchObject({
    status: "complete",
    stopReason: "end-of-content",
    scrollTarget: "document",
    scrollAttempts: 2,
    initialRecords: 6,
    newRecords: 8,
    totalRecords: 14,
    endOfContentDetected: true,
  });

  // Nested scroll container (document body has overflow: hidden)
  await open("/capture/nested-scroll", "Capture Nested Scroll");
  const nestedTab = await activeTab();
  const nestedRes = await loadMore(nestedTab.id, nestedTab.pageInstanceId);
  expect(nestedRes.ok).toBe(true);
  if (!nestedRes.ok) throw new Error(nestedRes.error.code);
  expect(nestedRes.value).toMatchObject({
    status: "complete",
    stopReason: "end-of-content",
    scrollTarget: "nested-container",
    scrollAttempts: 2,
    initialRecords: 5,
    newRecords: 8,
    totalRecords: 13,
    endOfContentDetected: true,
  });
});

test("enforces max-attempts, max-records and distinguishes partial no-growth from completion", async () => {
  // Endless feed (5/scroll) -> exhausted at 3 attempts.
  await open("/capture/endless", "Capture Endless");
  const tab1 = await activeTab();
  const endlessRes = await loadMore(tab1.id, tab1.pageInstanceId);
  expect(endlessRes.ok).toBe(true);
  if (!endlessRes.ok) throw new Error(endlessRes.error.code);
  expect(endlessRes.value).toMatchObject({
    status: "exhausted",
    stopReason: "max-attempts",
    scrollAttempts: 3,
    initialRecords: 5,
    newRecords: 15,
    totalRecords: 20,
    endOfContentDetected: false,
  });

  // Heavy endless feed (60/scroll) -> exhausted early at attempt 2 by max 100 new records!
  await open("/capture/endless-heavy", "Capture Heavy Endless");
  const tab2 = await activeTab();
  const heavyRes = await loadMore(tab2.id, tab2.pageInstanceId);
  expect(heavyRes.ok).toBe(true);
  if (!heavyRes.ok) throw new Error(heavyRes.error.code);
  expect(heavyRes.value).toMatchObject({
    status: "exhausted",
    stopReason: "max-records",
    scrollAttempts: 2,
    initialRecords: 5,
  });
  expect(heavyRes.value.newRecords).toBeGreaterThanOrEqual(100);

  // Stalled feed (scrollable, no new items, no end-of-content marker) -> partial / no-growth.
  await open("/capture/stalled", "Capture Stalled");
  const tab3 = await activeTab();
  const stalledRes = await loadMore(tab3.id, tab3.pageInstanceId);
  expect(stalledRes.ok).toBe(true);
  if (!stalledRes.ok) throw new Error(stalledRes.error.code);
  expect(stalledRes.value).toMatchObject({
    status: "partial",
    stopReason: "no-growth",
    newRecords: 0,
    endOfContentDetected: false,
  });
});

test("cancellation, navigation race, tab close and independent tabs during loading", async () => {
  // Open Tab A (slow-scroll) and Tab B (stalled, unrelated background tab).
  await open("/capture/slow-scroll", "Capture Slow Scroll");
  const tabA = await activeTab();
  await clickMenu(app, "new-tab");
  await page.getByTestId("palette-input").fill(`${fx.origin}/capture/stalled`);
  await page.getByTestId("palette-input").press("Enter");
  await expect
    .poll(async () => (await activeTab()).title, { timeout: 10_000 })
    .toBe("Capture Stalled");
  const tabB = await activeTab();
  await execute({ type: "tab.select", tabId: tabA.id });
  await expect.poll(async () => (await activeTab()).id).toBe(tabA.id);

  // 1. User cancellation during scroll loading.
  const startedCancel = Date.now();
  const pendingCancel = loadMore(tabA.id, tabA.pageInstanceId);
  await page.waitForTimeout(150);
  expect(await cancel(tabA.id)).toEqual({ ok: true, value: { cancelled: true } });
  const cancelled = await pendingCancel;
  expect(Date.now() - startedCancel).toBeLessThan(1200);
  expect(cancelled.ok && cancelled.value).toMatchObject({
    status: "cancelled",
    stopReason: "user-cancelled",
  });
  expect(cancelled.ok && cancelled.value.cancellationNote).toContain("physically interrupted");

  // Unrelated background Tab B was never scrolled!
  await execute({ type: "tab.select", tabId: tabB.id });
  await expect.poll(async () => (await activeTab()).id).toBe(tabB.id);
  expect(await inView<number>(app, `window.scrollY`)).toBe(0);

  // 2. Navigation race during loading cancels cleanly.
  await execute({ type: "tab.select", tabId: tabA.id });
  await expect.poll(async () => (await activeTab()).id).toBe(tabA.id);
  await inView(app, `window.scrollTo(0, 0)`);
  const pendingNav = loadMore(tabA.id, tabA.pageInstanceId);
  await page.waitForTimeout(150);
  await inView(app, `history.pushState({}, "", "/capture/slow-scroll/other")`);
  const navOutcome = await pendingNav;
  expect(navOutcome.ok && navOutcome.value).toMatchObject({
    status: "cancelled",
    stopReason: "navigated",
  });

  // 3. Closing tab during loading cancels cleanly with tab-closed.
  await open("/capture/slow-scroll", "Capture Slow Scroll");
  const tabCloseTarget = await activeTab();
  const pendingClose = loadMore(tabCloseTarget.id, tabCloseTarget.pageInstanceId);
  await page.waitForTimeout(150);
  await execute({ type: "tab.close", tabId: tabCloseTarget.id });
  const closeOutcome = await pendingClose;
  expect(closeOutcome.ok && closeOutcome.value).toMatchObject({
    status: "cancelled",
    stopReason: "tab-closed",
  });
});

test("dev graph inspector displays logical identity, mutation results and working load-more controls", async () => {
  await open("/capture/infinite", "Capture Infinite");
  await clickMenu(app, "graph-inspector");
  const inspector = page.getByTestId("graph-inspector");
  await expect(inspector).toBeVisible();

  await page.getByTestId("graph-capture").click();
  await expect(page.getByTestId("graph-status")).toContainText("rev 1");
  await expect(page.getByTestId("graph-block").first()).toContainText(/lg_[0-9a-f]{16}/);

  // Request additional content directly from the dev inspector button.
  await page.getByTestId("graph-load-more").click();
  await expect(page.getByTestId("graph-load-more-result")).toContainText(
    "complete (end-of-content)",
    {
      timeout: 10_000,
    },
  );
  await expect(page.getByTestId("graph-load-more-result")).toContainText("Scroll attempts");
  await expect(page.getByTestId("graph-load-more-result")).toContainText("New unique records");

  // Watch changes from the dev inspector and verify live mutation processing panel updates.
  await page.getByTestId("graph-observe").click();
  await expect(page.getByTestId("graph-observation")).toContainText("watching");
  await inView(
    app,
    `document.querySelector('[data-item-id="inf-1"] .score').textContent = "999 points"`,
  );
  await expect(page.getByTestId("graph-observation")).toContainText("#1", { timeout: 5_000 });
  await expect(page.getByTestId("graph-history")).toBeVisible();

  await page.getByTestId("graph-observe").click();
  await expect(page.getByTestId("graph-observation")).toContainText("stopped (disabled)");

  await page.getByRole("button", { name: "Close inspector" }).click();
  await expect(inspector).toHaveCount(0);
});
