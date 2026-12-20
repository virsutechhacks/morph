import {
  type GenerationFrame,
  libraryVersion,
  type MorphCommand,
  type MorphEvent,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import { buildPageGraph } from "@morph/page-graph";
import { expect, test, vi } from "vitest";
import { ground } from "../../../packages/ai-orchestrator/src/planning.js";
import { project } from "../../../packages/ai-orchestrator/src/projection.js";
import { metrics } from "../../../packages/ai-orchestrator/src/usage.js";
import { draft, fixture, rawFixture } from "../../../packages/ai-orchestrator/test/fixture.js";
import type { Generate } from "./generation-client.js";
import { MorphCoordinator } from "./morph.js";

async function setup(images = 0) {
  const input = await fixture("Orchid flowers", 1, "flowers", 2, 0, images),
    { pack, generationId } = input;
  const source = pack.sources[0];
  if (!source) throw new Error("Missing source");
  const { key } = source;
  const { tabId, pageInstanceId, navigationEpoch, captureRevision } = key;
  const document = { tabId, pageInstanceId, navigationEpoch };
  const start: MorphCommand = {
    ...document,
    type: "start",
    generationId,
    consent: true,
    objective: pack.objective,
  };
  const events: MorphEvent[] = [];
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<AbortSignal>();
  const browser = {
    activeTabId: tabId,
    capturePage: () => ({ ...document, url: source.url, lifecycle: "ready", contents: {} }),
    isMorph: () => true,
    setMorph: vi.fn(),
    execute: vi.fn(),
  };
  const context = {
    valid: vi.fn((_key: SnapshotKey) => true),
    status: async () => ({ snapshots: [source] }),
    collection: vi.fn(),
    inspect: async () => ({ pack }),
    resolves: vi.fn(async () => true),
    pinned: vi.fn((): SnapshotKey | null => null),
  };
  const capture = {
    capture: async () => ({ status: "captured", graph: { captureId: key.captureId } }),
    observe: vi.fn(async ({ enabled }: { enabled: boolean }) => ({ active: enabled })),
    cancel: vi.fn(),
    loadMore: vi.fn(async () => ({ newRecords: 4, stopReason: "max-attempts" })),
    latest: vi.fn((): unknown => null),
  };
  const eligible = vi.fn(async () => true);
  const generate: Generate = vi.fn(async (_input, signal, send) => {
    const base = {
      generationId,
      key,
      requestId: pack.requestId,
      scopeFingerprint: pack.scopeFingerprint,
      library: libraryVersion,
    } as const;
    await send({ ...base, sequence: 1, state: "analyzing" });
    await send({
      ...base,
      sequence: 2,
      state: "review",
      plan: ground(input, project(pack), draft),
    });
    entered.resolve(signal);
    await gate.promise;
    const complete: GenerationFrame = {
      ...base,
      sequence: 3,
      state: "completed",
      program: 'root = Stack([Paragraph("e1")])',
      metrics: {
        analysis: metrics("google/gemini-3.6-flash-free"),
        model: "google/gemini-4-hydrogen-free",
        usage: null,
        consumed: 2,
        durationMs: 1,
      },
    };
    await send(complete);
  });
  const ports = {
    browser,
    context,
    capture,
    eligible,
    api: {
      state: {
        state: "ready",
        health: {
          gatewayCredential: "configured",
          models: {
            generation: "google/gemini-4-hydrogen-free",
            analysis: "google/gemini-3.6-flash-free",
          },
        },
      },
      generate,
    },
    emit: (e: MorphEvent) => events.push(e),
    onEligible: vi.fn(),
  };
  const coordinator = new MorphCoordinator(
    ports as unknown as ConstructorParameters<typeof MorphCoordinator>[0],
  );
  const action = { ...document, generationId, captureRevision, eventId: crypto.randomUUID() };
  /**
   * P14G: the page is captured again (revision n) and the pin moves to it. `text` and `extra`
   * describe the newer page; the default is the same passages plus unrelated page activity.
   */
  const recapture = (
    revision: number,
    text = "Orchid flowers",
    extra = [
      { kind: "paragraph" as const, region: "complementary" as const, text: "Donate today" },
    ],
    rows = 2,
  ) => {
    const captureId = `cap_${String(revision).repeat(32)}`;
    const next: SnapshotKey = {
      ...key,
      snapshotId: crypto.randomUUID(),
      captureId,
      captureRevision: revision,
    };
    const graph = buildPageGraph(rawFixture(text, rows, 0, images, extra), {
      source: { ...next, capturedAt: "2026-12-19T00:00:01.000Z", httpStatus: 200 },
      captureId,
    });
    context.valid.mockImplementation((k: SnapshotKey) => sameSnapshot(k, next));
    context.pinned.mockReturnValue(next);
    capture.latest.mockReturnValue({ ...graph, captureId });
    context.status = async () => ({ snapshots: [{ ...source, key: next }] });
    return next;
  };
  return {
    recapture,
    ports,
    coordinator,
    events,
    start,
    gate,
    entered,
    action,
    browser,
    context,
    generate,
    capture,
  };
}
test.each(["navigation", "cancel", "revision"] as const)(
  "ignore late completion on %s",
  async (reason) => {
    const { coordinator, start, entered, gate, context, browser, events } = await setup();
    await coordinator.command(start);
    const signal = await entered.promise;
    if (reason === "cancel") await coordinator.command({ ...start, type: "cancel" });
    if (reason === "navigation")
      browser.capturePage = () => ({
        ...start,
        navigationEpoch: 1,
        url: "https://example.org/",
        contents: {},
      });
    if (reason === "revision") context.valid.mockReturnValue(false);
    coordinator.prune();
    expect(signal.aborted).toBe(true);
    gate.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    expect(events.at(-1)?.state).toBe(reason === "cancel" ? "cancelled" : "stale");
    expect(events.some((e) => e.state === "completed")).toBe(false);
  },
);
test("pin actions to a completed generation and reject replay, wrong tabs and stale load-more", async () => {
  const { coordinator, start, entered, gate, events, action, browser, generate, capture } =
    await setup();
  await coordinator.command(start);
  await entered.promise;
  const load = { ...action, type: "load" } as const;
  await expect(coordinator.command(load)).rejects.toThrow();
  gate.resolve();
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  browser.activeTabId = "tab_second";
  await expect(coordinator.command(load)).rejects.toThrow();
  browser.activeTabId = start.tabId;
  const open = { ...action, type: "open", alias: "e1", destination: "source" } as const;
  await coordinator.command(open);
  expect(browser.execute).toHaveBeenCalledWith({
    type: "tab.create",
    input: "https://example.org/flowers?view=plants",
    activate: true,
  });
  await expect(coordinator.command(open)).rejects.toThrow();
  await coordinator.command({ ...load, eventId: crypto.randomUUID() });
  expect(capture.loadMore).toHaveBeenCalledTimes(1);
  expect(events.at(-1)?.state).toBe("stale");
  expect(generate).toHaveBeenCalledTimes(1);
});
test("revoked evidence prevents inference", async () => {
  const { coordinator, start, events, context, generate } = await setup();
  context.resolves.mockResolvedValue(false);
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("stale"));
  expect(generate).not.toHaveBeenCalled();
});

test("source verification never floods the serial persistence queue (P14F)", async () => {
  const { coordinator, start, events, context, generate, gate } = await setup();
  let inFlight = 0;
  let peak = 0;
  context.resolves.mockImplementation(async () => {
    peak = Math.max(peak, ++inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    return true;
  });
  await coordinator.command(start);
  await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce());
  gate.resolve();
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  expect(context.resolves.mock.calls.length).toBeGreaterThan(1);
  expect(peak).toBe(1);
});

test("cancellation during observer installation releases the late observer", async () => {
  const { coordinator, start, capture, generate } = await setup();
  const installing = Promise.withResolvers<{ active: boolean }>();
  capture.observe.mockReturnValueOnce(installing.promise);
  await coordinator.command(start);
  await vi.waitFor(() => expect(capture.observe).toHaveBeenCalledOnce());
  await coordinator.command({ ...start, type: "cancel" });
  installing.resolve({ active: true });
  await vi.waitFor(() =>
    expect(capture.observe).toHaveBeenLastCalledWith({
      tabId: start.tabId,
      pageInstanceId: start.pageInstanceId,
      enabled: false,
    }),
  );
  expect(generate).not.toHaveBeenCalled();
});

test("a lost observation invalidates the generation before actions can run", async () => {
  const { coordinator, start, entered, gate, events, capture } = await setup();
  await coordinator.command(start);
  const signal = await entered.promise;
  coordinator.observationEnded(start.tabId);
  gate.resolve();
  expect(signal.aborted).toBe(true);
  expect(events.at(-1)?.state).toBe("stale");
  expect(capture.observe).toHaveBeenCalledOnce();
});

test("the same objective on an unchanged page reuses the result without a request", async () => {
  const { coordinator, start, gate, events, generate, browser, capture } = await setup();
  gate.resolve();
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  const again = { ...start, generationId: crypto.randomUUID() };
  await coordinator.command(again);
  expect(events.slice(-2).map((e) => [e.generationId, e.state, e.sequence])).toEqual([
    [again.generationId, "capturing", 1],
    [again.generationId, "completed", 2],
  ]);
  expect(events.at(-1)).toMatchObject({ reused: true, program: 'root = Stack([Paragraph("e1")])' });
  expect(events.at(-1)?.pack).toBeDefined();
  expect(generate).toHaveBeenCalledTimes(1);
  // The reused result keeps its observer and accepts actions under the new generation.
  expect(capture.observe).toHaveBeenCalledTimes(1);
  await coordinator.command({
    type: "open",
    tabId: start.tabId,
    pageInstanceId: start.pageInstanceId,
    navigationEpoch: start.navigationEpoch,
    generationId: again.generationId,
    captureRevision: events.at(-1)?.captureRevision ?? 0,
    eventId: crypto.randomUUID(),
    alias: "e1",
    destination: "source",
  });
  expect(browser.execute).toHaveBeenCalledTimes(1);
});

test("a changed objective or a changed page generates again", async () => {
  const { coordinator, start, gate, events, generate, context } = await setup();
  gate.resolve();
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  if (start.type !== "start") throw new Error();
  await coordinator.command({ ...start, generationId: crypto.randomUUID(), objective: "Other" });
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  context.valid.mockReturnValueOnce(false);
  await coordinator.command({ ...start, generationId: crypto.randomUUID(), objective: "Other" });
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(3));
});

test("Auto Morph starts once, reports itself, and reuses a valid result", async () => {
  const { coordinator, start, gate, events, generate, ports, browser } = await setup();
  if (start.type !== "start") throw new Error();
  expect(coordinator.automatic(start.tabId, "Orchid facts")).toBe("started");
  await vi.waitFor(() => expect(ports.onEligible).toHaveBeenCalledWith(start.tabId));
  expect(coordinator.automatic(start.tabId, "Orchid facts")).toBe("busy");
  gate.resolve();
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  expect(events.every((e) => e.automatic === true)).toBe(true);
  expect(coordinator.automatic(start.tabId, "Orchid facts")).toBe("reused");
  expect(browser.setMorph).toHaveBeenLastCalledWith(start.tabId, true);
  expect(generate).toHaveBeenCalledTimes(1);
});

test.each(["original", "tab switch"] as const)("Auto Morph stops at once on %s", async (reason) => {
  const { coordinator, start, entered, gate, events, browser } = await setup();
  if (start.type !== "start") throw new Error();
  coordinator.automatic(start.tabId, "Orchid facts");
  const signal = await entered.promise;
  if (reason === "original") {
    const { generationId: _, objective: __, consent: ___, ...document } = start;
    await coordinator.command({ ...document, type: "view", mode: "original" });
  } else {
    browser.activeTabId = "tab_other";
    coordinator.prune();
  }
  expect(signal.aborted).toBe(true);
  gate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  expect(events.at(-1)?.state).toBe("cancelled");
  expect(events.some((e) => e.state === "completed")).toBe(false);
});

test("a manual request on another tab is never cancelled by switching tabs", async () => {
  const { coordinator, start, entered, browser } = await setup();
  await coordinator.command(start);
  const signal = await entered.promise;
  browser.activeTabId = "tab_other";
  coordinator.prune();
  expect(signal.aborted).toBe(false);
});

test("source media resolves only registered assets of the live generation and document", async () => {
  const { coordinator, start, entered, gate, events, ports, context, browser } = await setup(2);
  const media = {
    resolve: vi.fn(async (_snapshot: string, asset: { id: string }) => ({
      status: "ready" as const,
      asset: asset.id,
      dataUrl: "data:image/png;base64,AAAA",
      width: 1,
      height: 1,
    })),
    forget: vi.fn(),
  };
  Object.assign(ports, { media });
  await coordinator.command(start);
  await entered.promise;
  const request = {
    tabId: start.tabId,
    pageInstanceId: start.pageInstanceId,
    navigationEpoch: start.navigationEpoch,
    generationId: start.type === "start" ? start.generationId : "",
    asset: "m1",
  };
  gate.resolve();
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  // P14F: registered images were already requested once while generation ran (prefetch).
  const prefetched = media.resolve.mock.calls.length;
  expect(prefetched).toBeGreaterThan(0);
  expect(await coordinator.media(request)).toMatchObject({ status: "ready", asset: "m1" });
  const snapshot = events.find((e) => e.pack)?.pack?.sources[0]?.key.snapshotId;
  expect(media.resolve).toHaveBeenCalledWith(
    snapshot,
    expect.objectContaining({
      id: "m1",
      media: expect.objectContaining({ src: "https://upload.example.org/figure-0.png" }),
    }),
  );
  const served = media.resolve.mock.calls.length;
  // Unregistered ids, other generations, other tabs and other documents never resolve.
  expect(await coordinator.media({ ...request, asset: "m9" })).toMatchObject({
    status: "unavailable",
    reason: "unregistered",
  });
  for (const other of [
    { ...request, generationId: crypto.randomUUID() },
    { ...request, tabId: "tab_other0" },
    { ...request, navigationEpoch: request.navigationEpoch + 1 },
  ])
    expect(await coordinator.media(other)).toMatchObject({
      status: "unavailable",
      reason: "stale",
    });
  // Revoked image evidence or an invalid pin is stale, never substituted.
  context.resolves.mockResolvedValueOnce(false);
  expect(await coordinator.media(request)).toMatchObject({ reason: "stale" });
  context.valid.mockReturnValue(false);
  expect(await coordinator.media(request)).toMatchObject({ reason: "stale" });
  // None of the refused requests reached the resolver.
  expect(media.resolve).toHaveBeenCalledTimes(served);
  expect(served).toBe(prefetched + 1);
  // Ending the job releases the snapshot's cached images.
  coordinator.prune();
  expect(media.forget).toHaveBeenCalledWith(snapshot);
  void browser;
});

const view = (start: MorphCommand, mode: "original" | "morph"): MorphCommand => ({
  type: "view",
  tabId: start.tabId,
  pageInstanceId: start.pageInstanceId,
  navigationEpoch: start.navigationEpoch,
  mode,
});

test("unrelated page activity keeps the result across ten Original/Morph switches (P14G)", async () => {
  const { coordinator, start, gate, events, generate, recapture, browser } = await setup();
  gate.resolve();
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  const completed = events.at(-1);
  for (let n = 0; n < 10; n++) {
    // A banner appears while the user is in Original: a new capture revision of the same page.
    if (n === 3) recapture(2);
    if (n === 7) recapture(3);
    await coordinator.command(view(start, n % 2 ? "morph" : "original"));
    await new Promise((r) => setTimeout(r, 0));
  }
  await vi.waitFor(() => expect(events.at(-1)?.captureRevision).toBe(3));
  expect(events.some((e) => e.state === "stale")).toBe(false);
  expect(events.at(-1)).toMatchObject({
    state: "completed",
    reused: true,
    generationId: completed?.generationId,
    program: completed?.program,
  });
  // The carried pack cites the newer snapshot; its evidence is the same passages.
  const pack = events.at(-1)?.pack;
  expect(pack?.sources[0]?.key.captureRevision).toBe(3);
  const original = events.find((e) => e.pack)?.pack;
  expect(pack?.records.map((r) => r.text)).toEqual(original?.records.map((r) => r.text));
  expect(pack?.requestId).toBe(original?.requestId);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(browser.setMorph).toHaveBeenCalledTimes(10);
  // Asking again for the same objective reuses the carried result: still no request.
  await coordinator.command({ ...start, generationId: crypto.randomUUID() });
  expect(events.at(-1)).toMatchObject({ state: "completed", reused: true });
  expect(generate).toHaveBeenCalledTimes(1);
});

test.each([
  ["a changed cited passage", "Orchid petals"],
  ["a removed cited passage", null],
] as const)("%s still makes the result stale (P14G)", async (_label, text) => {
  const { coordinator, start, gate, events, generate, recapture } = await setup();
  gate.resolve();
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  // Either the cited passages read differently, or only the first of them remains.
  if (text) recapture(2, text, []);
  else recapture(2, "Orchid flowers", [], 1);
  coordinator.prune();
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("stale"));
  expect(events.at(-1)?.message).toMatch(/source changed/i);
  expect(generate).toHaveBeenCalledTimes(1);
});

test("navigation still makes the result stale at once (P14G)", async () => {
  const { coordinator, start, gate, events, browser, recapture } = await setup();
  gate.resolve();
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  recapture(2);
  browser.capturePage = () => ({
    ...start,
    navigationEpoch: 1,
    url: "https://example.org/",
    contents: {},
  });
  coordinator.prune();
  expect(events.at(-1)).toMatchObject({ state: "stale", message: "Source navigated or closed." });
});

test("a transient observer stop recaptures locally and keeps an unchanged result (P14G)", async () => {
  const { coordinator, start, gate, events, generate, recapture, capture } = await setup();
  gate.resolve();
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  capture.capture = async () => {
    recapture(2);
    return { status: "captured", graph: { captureId: `cap_${"2".repeat(32)}` } };
  };
  coordinator.observationEnded(start.tabId, "error");
  await vi.waitFor(() => expect(events.at(-1)?.captureRevision).toBe(2));
  expect(events.at(-1)).toMatchObject({ state: "completed", reused: true });
  expect(capture.observe).toHaveBeenCalledTimes(2);
  expect(generate).toHaveBeenCalledTimes(1);
  // A navigation stop is never recovered.
  coordinator.observationEnded(start.tabId, "navigated");
  expect(events.at(-1)?.state).toBe("stale");
});

/** A refinement whose generation waits on `hold` and then ends as `end`. */
function refining(
  generate: ReturnType<typeof setup> extends Promise<infer S> ? S["generate"] : never,
  hold: Promise<void>,
  end: "fail" | "complete",
) {
  vi.mocked(generate).mockImplementationOnce(async (input, signal, send) => {
    const base = {
      generationId: input.generationId,
      key: input.pack.sources[0]?.key as SnapshotKey,
      requestId: input.pack.requestId,
      scopeFingerprint: input.pack.scopeFingerprint,
      library: libraryVersion,
    } as const;
    await send({ ...base, sequence: 1, state: "analyzing" });
    await Promise.race([
      hold,
      new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
    ]).catch(() => undefined);
    if (signal.aborted) return;
    if (end === "fail")
      await send({
        ...base,
        sequence: 2,
        state: "failed",
        error: {
          code: "generation.invalid",
          message: "The response could not be validated.",
          retryable: true,
        },
      } as GenerationFrame);
    else
      await send({
        ...base,
        sequence: 2,
        state: "completed",
        program: 'root = Stack([Paragraph("e2")])',
        metrics: {
          analysis: metrics("google/gemini-3.6-flash-free"),
          model: "google/gemini-4-hydrogen-free",
          usage: null,
          consumed: 2,
          durationMs: 1,
        },
      });
  });
}

test.each(["cancel", "fail"] as const)(
  "a refinement that ends by %s restores the previous result intact (P14G)",
  async (end) => {
    const { coordinator, start, gate, events, generate, capture } = await setup();
    gate.resolve();
    await coordinator.command(start);
    await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
    const before = events.at(-1);
    const hold = Promise.withResolvers<void>();
    refining(generate, hold.promise, end === "fail" ? "fail" : "complete");
    if (start.type !== "start") throw new Error();
    const refine = {
      ...start,
      generationId: crypto.randomUUID(),
      objective: "Compare the flowers",
    };
    await coordinator.command(refine);
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    if (end === "cancel") await coordinator.command({ ...refine, type: "cancel" });
    hold.resolve();
    await vi.waitFor(() => expect(events.at(-1)?.generationId).toBe(before?.generationId));
    expect(events.at(-2)?.state).toBe(end === "cancel" ? "cancelled" : "failed");
    expect(events.at(-1)).toMatchObject({
      state: "completed",
      reused: true,
      program: before?.program,
      captureRevision: before?.captureRevision,
    });
    expect(events.at(-1)?.message).toMatch(/previous result is unchanged/);
    // The restored result is live: its actions work and its observer is held.
    await coordinator.command({
      type: "open",
      tabId: start.tabId,
      pageInstanceId: start.pageInstanceId,
      navigationEpoch: start.navigationEpoch,
      generationId: before?.generationId ?? "",
      captureRevision: before?.captureRevision ?? 0,
      eventId: crypto.randomUUID(),
      alias: "e1",
      destination: "source",
    });
    expect(capture.observe).not.toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  },
);

test("a completed refinement replaces the previous result only once it passes (P14G)", async () => {
  const { coordinator, start, gate, events, generate, browser } = await setup();
  gate.resolve();
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  const before = events.at(-1);
  const hold = Promise.withResolvers<void>();
  refining(generate, hold.promise, "complete");
  if (start.type !== "start") throw new Error();
  const refine = { ...start, generationId: crypto.randomUUID(), objective: "Compare the flowers" };
  await coordinator.command(refine);
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
  // While the refinement runs, the previous result was not cancelled.
  expect(
    events.some((e) => e.generationId === before?.generationId && e.state === "cancelled"),
  ).toBe(false);
  hold.resolve();
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  expect(events.at(-1)).toMatchObject({
    generationId: refine.generationId,
    program: 'root = Stack([Paragraph("e2")])',
  });
  // The previous generation no longer accepts actions.
  await expect(
    coordinator.command({
      type: "open",
      tabId: start.tabId,
      pageInstanceId: start.pageInstanceId,
      navigationEpoch: start.navigationEpoch,
      generationId: before?.generationId ?? "",
      captureRevision: before?.captureRevision ?? 0,
      eventId: crypto.randomUUID(),
      alias: "e1",
      destination: "source",
    }),
  ).rejects.toThrow();
  void browser;
});
