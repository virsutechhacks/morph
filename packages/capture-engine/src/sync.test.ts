import {
  type CaptureUpdateEvent,
  loadMoreOutcomeSchema,
  type RawBlock,
  type RawCapture,
  type RawMutationBatch,
  type RawScrollStepResult,
  type RawTargetedCapture,
  type TabId,
} from "@morph/contracts";
import { beforeEach, describe, expect, test } from "vitest";
import type { NetworkFacts } from "./eligibility.js";
import {
  observerDisconnectScript,
  observerInstallScript,
  observerWaitScript,
  scrollStepScript,
  targetedCaptureScript,
} from "./script.js";
import { type CapturePorts, CaptureService, type CaptureTarget } from "./service.js";

const TAB_A = "tab_syncaaaa" as TabId;
const TAB_B = "tab_syncbbbb" as TabId;
const URL_ = "https://feed.example.com/list";

const card = (id: string, title: string, price: string) => ({
  key: id,
  fields: [
    {
      path: "0/h3/a",
      role: "heading" as const,
      label: "name",
      labelSource: "itemprop" as const,
      text: title,
      href: `https://feed.example.com/item/${id}`,
      datetime: null,
    },
    {
      path: "0/span.price",
      role: "text" as const,
      label: "price",
      labelSource: "class" as const,
      text: price,
      href: null,
      datetime: null,
    },
  ],
});

const dataset = (items: ReturnType<typeof card>[], targetToken?: string): RawBlock => ({
  kind: "records",
  region: "main",
  anchor: null,
  targetToken: targetToken ?? null,
  period: 1,
  signature: "div.card",
  containerId: "feed-list",
  containerSignature: "div.feed",
  records: items,
  truncated: 0,
});

const makeRaw = (blocks: RawBlock[], patch: Partial<RawCapture> = {}): RawCapture => ({
  version: 1,
  url: URL_,
  title: "Feed",
  lang: "en",
  contentType: "text/html",
  meta: {
    description: null,
    siteName: null,
    type: null,
    author: null,
    published: null,
    modified: null,
    canonical: null,
  },
  signals: {
    visiblePasswordFields: 0,
    hiddenPasswordFields: 0,
    paymentFields: 0,
    oneTimeCodeFields: 0,
    signedIn: false,
    noAi: false,
  },
  withheld: false,
  blocks,
  navigation: [],
  stats: {
    elements: 40,
    hidden: 0,
    controls: 0,
    editable: 0,
    sensitiveFields: 0,
    footnoteMarkers: 0,
    decorativeImages: 0,
  },
  unsupported: { frames: 0, canvas: 0, video: 0, audio: 0, embeds: 0, graphics: 0 },
  limits: [],
  timing: { extractMs: 3 },
  ...patch,
});

const makeScrollStep = (patch: Partial<RawScrollStepResult> = {}): RawScrollStepResult => ({
  target: "document",
  virtualized: false,
  moved: true,
  beforeScrollTop: 0,
  afterScrollTop: 600,
  beforeScrollHeight: 1200,
  afterScrollHeight: 1800,
  clientHeight: 600,
  atBottom: false,
  endOfContent: false,
  endOfContentSignal: null,
  busy: false,
  domGrew: true,
  settleMs: 50,
  ...patch,
});

interface Deferred {
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

class SyncHost implements CapturePorts {
  time = 0;
  step = 1;
  ids = 0;
  targets = new Map<TabId, CaptureTarget>();
  facts: NetworkFacts | null = { address: "public", authorization: false, status: 200 };
  scripts: { tabId: TabId; kind: string; script: string }[] = [];

  onFull: (tabId: TabId) => unknown = () =>
    JSON.stringify(
      makeRaw([
        { kind: "heading", region: "main", anchor: null, level: 1, text: "Feed", links: [] },
        dataset([card("i-1", "One", "$10"), card("i-2", "Two", "$20")], "tgt_1"),
      ]),
    );
  onTargeted: (tabId: TabId) => unknown = () =>
    JSON.stringify({
      version: 1,
      mode: "targeted",
      url: URL_,
      title: "Feed",
      contentType: "text/html",
      signals: makeRaw([]).signals,
      withheld: false,
      targets: [
        {
          token: "tgt_1",
          connected: true,
          compatible: true,
          blocks: [
            dataset(
              [card("i-1", "One", "$15"), card("i-2", "Two", "$20"), card("i-3", "Three", "$30")],
              "tgt_1",
            ),
          ],
        },
      ],
      fallbackRequired: false,
      fallbackReason: null,
      limits: [],
      timing: { extractMs: 1 },
    } satisfies RawTargetedCapture);
  onScroll: (tabId: TabId) => Promise<unknown> | unknown = () => JSON.stringify(makeScrollStep());
  waitDeferreds = new Map<TabId, Deferred[]>();
  scrollDeferreds = new Map<TabId, Deferred[]>();
  manualScroll = false;
  disconnectedTokens: string[] = [];

  constructor() {
    this.open(TAB_A, 1);
  }
  open(tabId: TabId, pageInstanceId: number, url = URL_, navigationEpoch = 1) {
    this.targets.set(tabId, { tabId, pageInstanceId, navigationEpoch, url, lifecycle: "ready" });
  }
  target(tabId: TabId) {
    const t = this.targets.get(tabId);
    return t ? { ...t } : null;
  }
  network() {
    return this.facts;
  }
  run(tabId: TabId, script: string): Promise<unknown> {
    if (script.startsWith("(function installPageObserver(")) {
      this.scripts.push({ tabId, kind: "observer-install", script });
      const match = /"token":"(obs_[0-9a-f]+)"/.exec(script);
      return Promise.resolve(
        JSON.stringify({ ok: true, token: match?.[1] ?? "", observedShadowRoots: 1 }),
      );
    }
    if (script.startsWith("(function waitPageObserverBatch(")) {
      this.scripts.push({ tabId, kind: "observer-wait", script });
      return new Promise((resolve, reject) => {
        const list = this.waitDeferreds.get(tabId) ?? [];
        list.push({ resolve, reject });
        this.waitDeferreds.set(tabId, list);
      });
    }
    if (script.startsWith("(function disconnectPageObserver(")) {
      this.scripts.push({ tabId, kind: "observer-disconnect", script });
      const match = /"token":"(obs_[0-9a-f]+)"/.exec(script);
      if (match?.[1]) this.disconnectedTokens.push(match[1]);
      const pending = this.waitDeferreds.get(tabId) ?? [];
      while (pending.length > 0) {
        pending.shift()?.resolve(JSON.stringify({ kind: "stopped", token: match?.[1] ?? "" }));
      }
      return Promise.resolve(JSON.stringify({ disconnected: true }));
    }
    if (script.startsWith("(async function performScrollStep(")) {
      this.scripts.push({ tabId, kind: "scroll", script });
      if (this.manualScroll) {
        return new Promise((resolve, reject) => {
          const list = this.scrollDeferreds.get(tabId) ?? [];
          list.push({ resolve, reject });
          this.scrollDeferreds.set(tabId, list);
        });
      }
      return Promise.resolve(this.onScroll(tabId));
    }
    if (script.includes('"mode":"targeted"')) {
      this.scripts.push({ tabId, kind: "targeted-capture", script });
      return Promise.resolve(this.onTargeted(tabId));
    }
    this.scripts.push({ tabId, kind: "full-capture", script });
    return Promise.resolve(this.onFull(tabId));
  }
  emitBatch(tabId: TabId, batch: RawMutationBatch): void {
    const next = this.waitDeferreds.get(tabId)?.shift();
    if (!next) throw new Error(`no pending observer wait for ${tabId}`);
    next.resolve(JSON.stringify(batch));
  }
  now() {
    this.time += this.step;
    return this.time;
  }
  clock() {
    return new Date("2026-12-18T12:00:00.000Z");
  }
  randomId() {
    this.ids += 1;
    return this.ids.toString(16).padStart(32, "0");
  }
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

let host: SyncHost;
let events: CaptureUpdateEvent[];
let service: CaptureService;

beforeEach(() => {
  host = new SyncHost();
  events = [];
  service = new CaptureService(host, {
    allowLoopback: false,
    onUpdate: (e) => events.push(e),
  });
});

describe("fixed isolated-world script safety", () => {
  test("scripts are fixed, self-contained and reject forged tokens", () => {
    const token = "obs_0123456789abcdef";
    for (const s of [
      targetedCaptureScript(["tgt_1", "bad';alert(1)//"]),
      observerInstallScript(token),
      observerWaitScript(token),
      observerDisconnectScript(token),
      scrollStepScript(),
    ]) {
      expect(s).not.toMatch(/\bimport\b|\brequire\(|\beval\(|new Function/);
    }
    // Malicious target tokens are stripped before serialization.
    const targeted = targetedCaptureScript(["tgt_1", "bad';alert(1)//"]);
    expect(targeted).toContain('"targetTokens":["tgt_1"]');
    expect(targeted).not.toContain("bad';alert(1)");
    expect(() => observerInstallScript("not-a-valid-token")).toThrow();
    expect(() => observerWaitScript("obs_zzzz")).toThrow();
  });
});

describe("dynamic DOM observation", () => {
  test("observes authorized page, uses targeted capture and falls back honestly", async () => {
    const state = await service.observe({ tabId: TAB_A, pageInstanceId: 1, enabled: true });
    expect(state).toMatchObject({ active: true, tabId: TAB_A, observedShadowRoots: 1 });
    const installScript = host.scripts.find((s) => s.kind === "observer-install")?.script ?? "";
    const token = /"token":"(obs_[0-9a-f]+)"/.exec(installScript)?.[1] ?? "";
    expect(token).toMatch(/^obs_/);
    await flushMicrotasks();

    // Emit a targeted-eligible batch -> runs targeted capture instead of full page traversal!
    host.emitBatch(TAB_A, {
      kind: "batch",
      token,
      seq: 1,
      rawMutations: 25,
      meaningfulMutations: 2,
      ignoredMutations: 23,
      categories: { added: 1, removed: 0, text: 1, attributes: 0, shadow: 0, lazy: 0 },
      targetTokens: ["tgt_1"],
      targetedEligible: true,
      fallbackReason: null,
      coalescedMs: 500,
      observedShadowRoots: 1,
    });
    await flushMicrotasks();

    const firstMutation = events.find((e) => e.kind === "mutation-captured");
    expect(firstMutation?.kind).toBe("mutation-captured");
    if (firstMutation?.kind === "mutation-captured") {
      expect(firstMutation.mutation.captureMode).toBe("targeted");
      expect(firstMutation.outcome.status).toBe("captured");
      if (firstMutation.outcome.status === "captured") {
        expect(firstMutation.outcome.changes).toMatchObject({
          captureMode: "targeted",
          added: 1,
          changed: 1,
        });
      }
    }

    // Emit a batch where targeted extraction requests fallback -> cleanly falls back to full capture!
    host.onTargeted = () =>
      JSON.stringify({
        version: 1,
        mode: "targeted",
        url: URL_,
        title: "Feed",
        contentType: "text/html",
        signals: makeRaw([]).signals,
        withheld: false,
        targets: [{ token: "tgt_1", connected: false, compatible: false, blocks: [] }],
        fallbackRequired: true,
        fallbackReason: "target-disconnected",
        limits: [],
        timing: { extractMs: 1 },
      } satisfies RawTargetedCapture);
    host.emitBatch(TAB_A, {
      kind: "batch",
      token,
      seq: 2,
      rawMutations: 4,
      meaningfulMutations: 1,
      ignoredMutations: 3,
      categories: { added: 0, removed: 1, text: 0, attributes: 0, shadow: 0, lazy: 0 },
      targetTokens: ["tgt_1"],
      targetedEligible: true,
      fallbackReason: null,
      coalescedMs: 500,
      observedShadowRoots: 1,
    });
    await flushMicrotasks();

    const mutationEvents = events.filter((e) => e.kind === "mutation-captured");
    expect(mutationEvents).toHaveLength(2);
    const second = mutationEvents[1];
    expect(second?.kind === "mutation-captured" && second.mutation.captureMode).toBe(
      "full-fallback",
    );
    expect(service.observation(TAB_A)).toMatchObject({
      active: true,
      batchesProcessed: 2,
      targetedCaptures: 1,
      fullFallbackCaptures: 1,
      ignoredMutations: 26,
    });

    // Stopping disconnects observer cleanly.
    const stopped = await service.observe({ tabId: TAB_A, pageInstanceId: 1, enabled: false });
    expect(stopped).toMatchObject({ active: false, stopReason: "disabled" });
    expect(host.disconnectedTokens).toContain(token);
    expect(service.stats().activeObservers).toBe(0);
  });

  test("stops observation immediately on SPA route change, ineligibility or tab close", async () => {
    await service.observe({ tabId: TAB_A, pageInstanceId: 1, enabled: true });
    expect(service.stats().activeObservers).toBe(1);

    // SPA route advances navigationEpoch on the SAME pageInstanceId -> must explicitly disconnect!
    host.open(TAB_A, 1, "https://feed.example.com/list/page2", 2);
    service.prune([...host.targets.values()].map(({ url: _u, ...doc }) => doc));
    expect(service.stats().activeObservers).toBe(0);
    expect(host.disconnectedTokens.length).toBe(1);
    expect(service.latest(TAB_A, 1)).toBeNull();

    // Dynamic injection of password form makes page ineligible -> stops observing & drops graph.
    host.open(TAB_A, 2, URL_, 1);
    await service.observe({ tabId: TAB_A, pageInstanceId: 2, enabled: true });
    const install2 = host.scripts.filter((s) => s.kind === "observer-install").at(-1)?.script ?? "";
    const token2 = /"token":"(obs_[0-9a-f]+)"/.exec(install2)?.[1] ?? "";
    host.onFull = () =>
      JSON.stringify(
        makeRaw([], {
          withheld: true,
          signals: { ...makeRaw([]).signals, visiblePasswordFields: 1 },
        }),
      );
    host.emitBatch(TAB_A, {
      kind: "batch",
      token: token2,
      seq: 1,
      rawMutations: 1,
      meaningfulMutations: 1,
      ignoredMutations: 0,
      categories: { added: 1, removed: 0, text: 0, attributes: 0, shadow: 0, lazy: 0 },
      targetTokens: [],
      targetedEligible: false,
      fallbackReason: "eligibility-signal",
      coalescedMs: 200,
      observedShadowRoots: 0,
    });
    await flushMicrotasks();
    expect(service.stats().activeObservers).toBe(0);
    expect(service.latest(TAB_A, 2)).toBeNull();
  });
});

describe("bounded infinite-scroll loading", () => {
  test("stops at end-of-content with status complete", async () => {
    let items = [card("i-1", "One", "$1"), card("i-2", "Two", "$2"), card("i-3", "Three", "$3")];
    host.onFull = () => JSON.stringify(makeRaw([dataset(items)]));
    let step = 0;
    host.onScroll = () => {
      step += 1;
      items = [...items, card(`i-${3 + step}`, `Item ${3 + step}`, `$${3 + step}`)];
      return JSON.stringify(
        makeScrollStep({
          endOfContent: step === 2,
          endOfContentSignal: step === 2 ? "No more items" : null,
          atBottom: step === 2,
        }),
      );
    };

    const outcome = loadMoreOutcomeSchema.parse(
      await service.loadMore({ tabId: TAB_A, pageInstanceId: 1 }),
    );
    expect(outcome).toMatchObject({
      status: "complete",
      stopReason: "end-of-content",
      scrollAttempts: 2,
      initialRecords: 3,
      newRecords: 2,
      totalRecords: 5,
      endOfContentDetected: true,
      endOfContentSignal: "No more items",
    });
  });

  test("distinguishes temporary lack of new content (partial/no-growth) from detected completion", async () => {
    host.onScroll = () =>
      JSON.stringify(
        makeScrollStep({
          moved: true,
          domGrew: false,
          endOfContent: false,
          atBottom: true,
          busy: false,
        }),
      );

    const outcome = await service.loadMore({ tabId: TAB_A, pageInstanceId: 1 });
    expect(outcome).toMatchObject({
      status: "partial",
      stopReason: "no-growth",
      scrollAttempts: 2,
      newRecords: 0,
      endOfContentDetected: false,
    });
  });

  test("enforces max 3 scroll attempts on an endless feed", async () => {
    let count = 3;
    const buildItems = () =>
      Array.from({ length: count }, (_, i) => card(`r-${i + 1}`, `Row ${i + 1}`, `$${i + 1}`));
    host.onFull = () => JSON.stringify(makeRaw([dataset(buildItems())]));
    host.onScroll = () => {
      count += 5;
      return JSON.stringify(makeScrollStep());
    };

    const outcome = await service.loadMore({ tabId: TAB_A, pageInstanceId: 1 });
    expect(outcome).toMatchObject({
      status: "exhausted",
      stopReason: "max-attempts",
      scrollAttempts: 3,
      initialRecords: 3,
      newRecords: 15,
      totalRecords: 18,
    });
  });

  test("enforces max 100 new records budget early before attempt 3", async () => {
    let count = 5;
    const buildItems = () =>
      Array.from({ length: count }, (_, i) => card(`r-${i + 1}`, `Row ${i + 1}`, `$${i + 1}`));
    host.onFull = () => JSON.stringify(makeRaw([dataset(buildItems())]));
    host.onScroll = () => {
      count += 60;
      return JSON.stringify(makeScrollStep());
    };

    const outcome = await service.loadMore({ tabId: TAB_A, pageInstanceId: 1 });
    expect(outcome).toMatchObject({
      status: "exhausted",
      stopReason: "max-records",
      scrollAttempts: 2,
      initialRecords: 5,
      newRecords: 120,
    });
  });

  test("enforces 10-second operation time budget and 500 ms capture budget", async () => {
    let count = 3;
    host.onFull = () =>
      JSON.stringify(
        makeRaw([
          dataset(Array.from({ length: count }, (_, i) => card(`r-${i}`, `Row ${i}`, "$1"))),
        ]),
      );
    host.onScroll = () => {
      count += 3;
      host.time += 6000;
      return JSON.stringify(makeScrollStep());
    };
    const timedOut = await service.loadMore({ tabId: TAB_A, pageInstanceId: 1 });
    expect(timedOut).toMatchObject({ status: "exhausted", stopReason: "time-budget" });

    // Capture exceeding 500 ms stops load-more with capture-budget.
    host.open(TAB_B, 9);
    let captures = 0;
    host.onFull = () => {
      captures += 1;
      if (captures === 2) host.time += 600;
      return JSON.stringify(makeRaw([dataset([card("a", "A", "$1"), card("b", "B", "$2")])]));
    };
    host.onScroll = () => JSON.stringify(makeScrollStep());
    const capBudget = await service.loadMore({ tabId: TAB_B, pageInstanceId: 9 });
    expect(capBudget).toMatchObject({ status: "exhausted", stopReason: "capture-budget" });
  });

  test("cancellation during scroll ends immediately and documents logical cancellation", async () => {
    host.manualScroll = true;
    const pending = service.loadMore({ tabId: TAB_A, pageInstanceId: 1 });
    await flushMicrotasks();
    expect(service.cancel(TAB_A)).toBe(true);
    const outcome = await pending;
    expect(outcome).toMatchObject({
      status: "cancelled",
      stopReason: "user-cancelled",
    });
    expect(outcome.cancellationNote).toContain("cannot be physically interrupted");
    // Late scroll resolution is discarded cleanly.
    host.scrollDeferreds.get(TAB_A)?.shift()?.resolve(JSON.stringify(makeScrollStep()));
    await flushMicrotasks();
    expect(service.stats().activeLoaders).toBe(0);
  });

  test("closing, navigating or crashing during load-more stops cleanly without touching other tabs", async () => {
    host.open(TAB_B, 5, "https://feed.example.com/other");
    host.manualScroll = true;

    // Close TAB_A while loading -> cancelled/tab-closed; TAB_B is never scrolled.
    const loadingA = service.loadMore({ tabId: TAB_A, pageInstanceId: 1 });
    await flushMicrotasks();
    host.targets.delete(TAB_A);
    service.prune([...host.targets.values()].map(({ url: _u, ...doc }) => doc));
    expect(await loadingA).toMatchObject({ status: "cancelled", stopReason: "tab-closed" });
    expect(host.scripts.some((s) => s.tabId === TAB_B && s.kind === "scroll")).toBe(false);

    // Renderer crash on TAB_B -> failed/renderer-crashed.
    host.onFull = () =>
      JSON.stringify(
        makeRaw([dataset([card("b1", "B1", "$1")])], { url: "https://feed.example.com/other" }),
      );
    const loadingB = service.loadMore({ tabId: TAB_B, pageInstanceId: 5 });
    await flushMicrotasks();
    host.targets.set(TAB_B, {
      ...(host.target(TAB_B) as CaptureTarget),
      lifecycle: "crashed",
    });
    service.prune([...host.targets.values()].map(({ url: _u, ...doc }) => doc));
    expect(await loadingB).toMatchObject({ status: "failed", stopReason: "renderer-crashed" });
  });

  test("refuses to scroll ineligible pages and dispose releases all resources", async () => {
    host.open(TAB_A, 1, "http://feed.example.com/insecure");
    const outcome = await service.loadMore({ tabId: TAB_A, pageInstanceId: 1 });
    expect(outcome).toMatchObject({
      status: "failed",
      stopReason: "ineligible",
      scrollAttempts: 0,
      ineligibleReasons: ["insecure-transport"],
    });
    expect(host.scripts).toHaveLength(0);

    host.open(TAB_A, 2, URL_);
    await service.observe({ tabId: TAB_A, pageInstanceId: 2, enabled: true });
    expect(service.stats().activeObservers).toBe(1);
    expect(service.stats().retainedGraphs).toBe(1);
    service.dispose();
    expect(service.stats()).toEqual({
      retainedGraphs: 0,
      activeObservers: 0,
      inFlightCaptures: 0,
      activeLoaders: 0,
    });
  });
});

test.each(["navigation", "disable", "replace"])(
  "discards a late targeted script after observer %s",
  async (reason) => {
    const request = { tabId: TAB_A, pageInstanceId: 1 };
    await service.observe({ ...request, enabled: true });
    const script = host.scripts.find((s) => s.kind === "observer-install")?.script ?? "";
    const token = /"token":"(obs_[0-9a-f]+)"/.exec(script)?.[1] ?? "";
    const payload = host.onTargeted(TAB_A);
    const pending = Promise.withResolvers<unknown>();
    host.onTargeted = () => pending.promise;
    host.emitBatch(TAB_A, {
      kind: "batch",
      token,
      seq: 1,
      rawMutations: 1,
      meaningfulMutations: 1,
      ignoredMutations: 0,
      categories: { added: 1, removed: 0, text: 0, attributes: 0, shadow: 0, lazy: 0 },
      targetTokens: ["tgt_1"],
      targetedEligible: true,
      fallbackReason: null,
      coalescedMs: 500,
      observedShadowRoots: 1,
    });
    await flushMicrotasks();
    expect(host.scripts.at(-1)?.kind).toBe("targeted-capture");
    if (reason === "navigation") {
      host.open(TAB_A, 1, URL_, 2);
      service.prune([...host.targets.values()]);
    } else {
      await service.observe({ ...request, enabled: false });
      if (reason === "replace") await service.observe({ ...request, enabled: true });
    }
    if (reason === "replace") pending.resolve(payload);
    else pending.reject(new Error("disconnected"));
    await flushMicrotasks();
    expect(host.scripts.filter((s) => s.kind === "full-capture")).toHaveLength(1);
    expect(service.latest(TAB_A, 1)?.source.captureRevision).toBe(
      reason === "navigation" ? undefined : 1,
    );
    service.dispose();
  },
);
