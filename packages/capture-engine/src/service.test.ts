import {
  captureOutcomeSchema,
  MorphError,
  type RawBlock,
  type RawCapture,
  type TabId,
} from "@morph/contracts";
import { beforeEach, describe, expect, test } from "vitest";
import type { NetworkFacts } from "./eligibility.js";
import { captureScript, EXTRACTOR_BUDGET_MS } from "./script.js";
import { type CapturePorts, CaptureService, type CaptureTarget } from "./service.js";

const TAB_A = "tab_aaaaaaaa" as TabId;
const TAB_B = "tab_bbbbbbbb" as TabId;
const URL_ = "https://example.com/articles/browsers";

const paragraph = (text: string): RawBlock => ({
  kind: "paragraph",
  region: "main",
  anchor: null,
  text,
  links: [],
});

function raw(patch: Partial<RawCapture> = {}): RawCapture {
  return {
    version: 1,
    url: URL_,
    title: "Browsers",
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
    blocks: [
      { kind: "heading", region: "main", anchor: null, level: 1, text: "Browsers", links: [] },
      paragraph("A browser renders documents from the web."),
    ],
    navigation: [],
    stats: {
      elements: 20,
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
  };
}

interface Deferred {
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

class FakeHost implements CapturePorts {
  time = 0;
  ids = 0;
  targets = new Map<TabId, CaptureTarget>();
  facts: NetworkFacts | null = { address: "public", authorization: false, status: 200 };
  scripts: string[] = [];
  pending: Deferred[] = [];
  result: (tabId: TabId) => unknown = () => JSON.stringify(raw());
  /** When set, `run` waits for the test to settle it. */
  manual = false;
  /** Simulated time each step takes. */
  step = 1;

  constructor() {
    this.open(TAB_A, 7);
  }
  open(tabId: TabId, pageInstanceId: number, url = URL_) {
    this.targets.set(tabId, { tabId, pageInstanceId, navigationEpoch: 1, url, lifecycle: "ready" });
  }
  target(tabId: TabId) {
    const target = this.targets.get(tabId);
    return target ? { ...target } : null;
  }
  network() {
    return this.facts;
  }
  run(tabId: TabId, script: string): Promise<unknown> {
    this.scripts.push(script);
    if (this.manual)
      return new Promise((resolve, reject) => this.pending.push({ resolve, reject }));
    return Promise.resolve(this.result(tabId));
  }
  now() {
    this.time += this.step;
    return this.time;
  }
  clock() {
    return new Date("2026-12-18T10:00:00.000Z");
  }
  randomId() {
    this.ids += 1;
    return this.ids.toString(16).padStart(32, "0");
  }
}

const code = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    if (error instanceof MorphError) return error.code;
    throw error;
  }
  return "resolved";
};

let host: FakeHost;
let service: CaptureService;
beforeEach(() => {
  host = new FakeHost();
  service = new CaptureService(host, { allowLoopback: false });
});

describe("CaptureService", () => {
  test("captures a validated, attributed graph within the budget", async () => {
    const outcome = captureOutcomeSchema.parse(
      await service.capture({ tabId: TAB_A, pageInstanceId: 7 }),
    );
    if (outcome.status !== "captured") throw new Error("expected a graph");
    const { graph } = outcome;
    expect(graph.captureId).toBe(`cap_${"1".padStart(32, "0")}`);
    expect(graph.trust).toBe("untrusted-web-content");
    expect(graph.source).toMatchObject({
      tabId: TAB_A,
      pageInstanceId: 7,
      navigationEpoch: 1,
      captureRevision: 1,
      capturedAt: "2026-12-18T10:00:00.000Z",
      url: URL_,
      httpStatus: 200,
    });
    expect(graph.blocks.map((b) => b.kind)).toEqual(["heading", "paragraph"]);
    expect(graph.timings.budgetMs).toBe(500);
    expect(graph.timings.totalMs).toBeLessThanOrEqual(500);
    expect(outcome.changes).toBeNull();
    expect(host.scripts).toEqual([captureScript()]);
  });

  test("runs only the fixed application script", () => {
    const script = captureScript();
    expect(script).toBe(captureScript());
    expect(script.startsWith("(function extractPage(")).toBe(true);
    expect(script).toContain(`"timeBudgetMs":${EXTRACTOR_BUDGET_MS}`);
    expect(script).not.toMatch(/\bimport\b|\brequire\(|\beval\(|new Function/);
  });

  test("a second capture of the same page reports what changed", async () => {
    await service.capture({ tabId: TAB_A, pageInstanceId: 7 });
    host.result = () =>
      JSON.stringify(
        raw({ blocks: [...raw().blocks, paragraph("Engines parse, lay out and paint.")] }),
      );
    const outcome = await service.capture({ tabId: TAB_A, pageInstanceId: 7 });
    if (outcome.status !== "captured") throw new Error("expected a graph");
    expect(outcome.graph.source.captureRevision).toBe(2);
    expect(outcome.changes).toMatchObject({
      previousRevision: 1,
      added: 1,
      removed: 0,
      changed: 0,
      unchanged: 2,
    });
    expect(service.latest(TAB_A, 7)?.captureId).toBe(outcome.graph.captureId);
  });

  test("requests for another page instance or an unready page are refused", async () => {
    expect(await code(service.capture({ tabId: TAB_A, pageInstanceId: 6 }))).toBe("capture.stale");
    host.targets.set(TAB_A, { ...(host.target(TAB_A) as CaptureTarget), lifecycle: "loading" });
    expect(await code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }))).toBe(
      "capture.not_ready",
    );
    expect(await code(service.capture({ tabId: TAB_B, pageInstanceId: 1 }))).toBe(
      "browser.unknown_tab",
    );
    expect(host.scripts).toHaveLength(0);
  });

  test("ineligible URLs and origins never run the script", async () => {
    host.open(TAB_A, 7, "http://example.com/");
    expect(await service.capture({ tabId: TAB_A, pageInstanceId: 7 })).toEqual({
      status: "ineligible",
      tabId: TAB_A,
      pageInstanceId: 7,
      reasons: ["insecure-transport"],
    });
    host.open(TAB_A, 7);
    host.facts = null;
    expect(await service.capture({ tabId: TAB_A, pageInstanceId: 7 })).toMatchObject({
      reasons: ["unverified-origin"],
    });
    host.facts = { address: "public", authorization: true, status: 200 };
    expect(await service.capture({ tabId: TAB_A, pageInstanceId: 7 })).toMatchObject({
      reasons: ["authenticated-request"],
    });
    expect(host.scripts).toHaveLength(0);
  });

  test("document signals make a page ineligible and drop what was held", async () => {
    await service.capture({ tabId: TAB_A, pageInstanceId: 7 });
    host.result = () =>
      JSON.stringify(
        raw({
          withheld: true,
          blocks: [],
          signals: { ...raw().signals, visiblePasswordFields: 1, signedIn: true },
        }),
      );
    expect(await service.capture({ tabId: TAB_A, pageInstanceId: 7 })).toMatchObject({
      status: "ineligible",
      reasons: ["credential-form", "signed-in"],
    });
    expect(service.latest(TAB_A, 7)).toBeNull();
  });

  test("a navigation while the script runs makes the result stale", async () => {
    host.manual = true;
    const work = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
    await Promise.resolve();
    host.open(TAB_A, 8, "https://example.com/other");
    host.pending[0]?.resolve(JSON.stringify(raw()));
    expect(await work).toBe("capture.stale");
  });

  test("a same-document route change while the script runs makes the result stale", async () => {
    host.manual = true;
    const work = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
    await Promise.resolve();
    host.targets.set(TAB_A, {
      ...(host.target(TAB_A) as CaptureTarget),
      navigationEpoch: 2,
      url: "https://example.com/articles/engines",
    });
    host.pending[0]?.resolve(JSON.stringify(raw()));
    expect(await work).toBe("capture.stale");
  });

  test("a newer capture of the same tab supersedes an older one", async () => {
    host.manual = true;
    const first = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
    const second = service.capture({ tabId: TAB_A, pageInstanceId: 7 });
    await Promise.resolve();
    host.pending[1]?.resolve(JSON.stringify(raw()));
    host.pending[0]?.resolve(JSON.stringify(raw()));
    const outcome = await second;
    expect(await first).toBe("capture.stale");
    expect(outcome.status === "captured" && outcome.graph.source.captureRevision).toBe(2);
  });

  test("a result for a different document URL is stale", async () => {
    host.result = () => JSON.stringify(raw({ url: "https://example.com/elsewhere" }));
    expect(await code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }))).toBe("capture.stale");
  });

  test("malformed results are rejected", async () => {
    host.result = () => "{not json";
    expect(await code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }))).toBe(
      "capture.invalid_result",
    );
    host.result = () => JSON.stringify({ ...raw(), blocks: [{ kind: "script", text: "x" }] });
    expect(await code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }))).toBe(
      "capture.invalid_result",
    );
    host.result = () => 42;
    expect(await code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }))).toBe(
      "capture.invalid_result",
    );
  });

  test("a page that does not answer within the budget times out", async () => {
    const quick = new CaptureService(host, { allowLoopback: false, budgetMs: 120 });
    host.manual = true;
    host.step = 0;
    expect(await code(quick.capture({ tabId: TAB_A, pageInstanceId: 7 }))).toBe("capture.timeout");
  });

  test("work that overruns the budget is rejected, not returned late", async () => {
    host.step = 90;
    expect(await code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }))).toBe(
      "capture.timeout",
    );
    expect(service.latest(TAB_A, 7)).toBeNull();
  });

  test("tabs showing the same URL are captured independently", async () => {
    host.open(TAB_B, 9);
    host.manual = true;
    const a = service.capture({ tabId: TAB_A, pageInstanceId: 7 });
    const b = service.capture({ tabId: TAB_B, pageInstanceId: 9 });
    await Promise.resolve();
    for (const pending of host.pending) pending.resolve(JSON.stringify(raw()));
    const [first, second] = await Promise.all([a, b]);
    if (first.status !== "captured" || second.status !== "captured") throw new Error("graphs");
    expect(first.graph.source).toMatchObject({ tabId: TAB_A, pageInstanceId: 7 });
    expect(second.graph.source).toMatchObject({ tabId: TAB_B, pageInstanceId: 9 });
    expect(first.graph.captureId).not.toBe(second.graph.captureId);
    expect(first.graph.source.captureRevision).toBe(1);
    expect(second.graph.source.captureRevision).toBe(1);
    // Evidence ids are scoped to the page instance, so equal pages in two tabs never collide.
    expect(first.graph.blocks[1]?.id).not.toBe(second.graph.blocks[1]?.id);
  });

  describe("cancellation and lifecycle", () => {
    const documents = () =>
      [...host.targets.values()].map(({ url: _url, ...document }) => document);

    test("an explicit cancel ends the capture at once and discards its late result", async () => {
      host.manual = true;
      const work = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      await Promise.resolve();
      expect(service.cancel(TAB_A)).toBe(true);
      expect(await work).toBe("capture.cancelled");
      host.pending[0]?.resolve(JSON.stringify(raw()));
      await Promise.resolve();
      expect(service.latest(TAB_A, 7)).toBeNull();
      expect(service.cancel(TAB_A)).toBe(false);
    });

    test("closing the tab cancels its capture", async () => {
      host.manual = true;
      const work = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      await Promise.resolve();
      host.targets.delete(TAB_A);
      service.prune(documents());
      // The script's promise failing as the page goes away does not change the reason.
      host.pending[0]?.reject(new Error("Render frame was disposed"));
      expect(await work).toBe("capture.cancelled");
    });

    test("a tab closing is cancelled even when its script fails before the model says so", async () => {
      host.manual = true;
      const work = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      await Promise.resolve();
      host.targets.delete(TAB_A);
      host.pending[0]?.reject(new Error("Render frame was disposed"));
      expect(await work).toBe("capture.cancelled");
    });

    test("a renderer crash ends the capture as failed", async () => {
      host.manual = true;
      const work = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      await Promise.resolve();
      host.targets.set(TAB_A, { ...(host.target(TAB_A) as CaptureTarget), lifecycle: "crashed" });
      service.prune(documents());
      expect(await work).toBe("capture.failed");
    });

    test("a committed navigation or route change ends the capture as stale", async () => {
      host.manual = true;
      const work = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      await Promise.resolve();
      service.prune(documents());
      host.targets.set(TAB_A, {
        ...(host.target(TAB_A) as CaptureTarget),
        navigationEpoch: 2,
        url: "https://example.com/articles/engines",
      });
      service.prune(documents());
      expect(await work).toBe("capture.stale");
    });

    test("a newer capture rejects the older one without waiting for its script", async () => {
      host.manual = true;
      const first = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      const second = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      // The first script has not answered, yet the first capture is already over.
      expect(await first).toBe("capture.stale");
      host.pending[1]?.resolve(JSON.stringify(raw()));
      expect(await second).toBe("resolved");
    });

    test("cancelling one tab never touches another tab's capture", async () => {
      host.open(TAB_B, 9, "https://example.com/other");
      host.result = (tab) =>
        JSON.stringify(raw({ url: tab === TAB_B ? "https://example.com/other" : URL_ }));
      host.manual = true;
      const a = code(service.capture({ tabId: TAB_A, pageInstanceId: 7 }));
      const b = service.capture({ tabId: TAB_B, pageInstanceId: 9 });
      await Promise.resolve();
      service.cancel(TAB_A);
      host.pending[1]?.resolve(host.result(TAB_B));
      expect(await a).toBe("capture.cancelled");
      const outcome = await b;
      expect(outcome.status === "captured" && outcome.graph.source.tabId).toBe(TAB_B);
    });
  });

  test("graphs are released with their tab and bounded in number", async () => {
    await service.capture({ tabId: TAB_A, pageInstanceId: 7 });
    service.release(TAB_A);
    expect(service.latest(TAB_A, 7)).toBeNull();
    const small = new CaptureService(host, { allowLoopback: false, retainedGraphs: 2 });
    const tabs = ["tab_cccccccc", "tab_dddddddd", "tab_eeeeeeee"] as TabId[];
    for (const [i, tab] of tabs.entries()) {
      host.open(tab, 20 + i);
      await small.capture({ tabId: tab, pageInstanceId: 20 + i });
    }
    expect(small.latest(tabs[0] as TabId, 20)).toBeNull();
    expect(small.latest(tabs[2] as TabId, 22)).not.toBeNull();
  });
});

test("only accepted graphs reach the retention port, including eviction, crash and denial", async () => {
  const events: string[] = [];
  const capture = new CaptureService(host, {
    allowLoopback: false,
    retainedGraphs: 1,
    onRetained: (graph) => events.push(graph.captureId),
    onForgotten: (id) => events.push(id),
  });
  const a = await capture.capture({ tabId: TAB_A, pageInstanceId: 7 });
  if (a.status !== "captured") throw new Error("capture failed");
  expect(events).toEqual([a.graph.captureId]);
  host.open(TAB_B, 8);
  const b = await capture.capture({ tabId: TAB_B, pageInstanceId: 8 });
  if (b.status !== "captured") throw new Error("capture failed");
  expect(events.slice(-2)).toEqual([TAB_A, b.graph.captureId]);
  capture.prune([{ tabId: TAB_B, pageInstanceId: 8, navigationEpoch: 1, lifecycle: "crashed" }]);
  expect(events.at(-1)).toBe(TAB_B);
  await capture.capture({ tabId: TAB_A, pageInstanceId: 7 });
  host.facts = null;
  await capture.observe({ tabId: TAB_A, pageInstanceId: 7, enabled: true });
  expect(events.at(-1)).toBe(TAB_A);
  expect(capture.latest(TAB_A, 7)).toBeNull();
});
