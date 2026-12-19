import {
  type GenerationFrame,
  libraryVersion,
  type MorphCommand,
  type MorphEvent,
} from "@morph/contracts";
import { expect, test, vi } from "vitest";
import { ground } from "../../../packages/ai-orchestrator/src/planning.js";
import { project } from "../../../packages/ai-orchestrator/src/projection.js";
import { metrics } from "../../../packages/ai-orchestrator/src/usage.js";
import { draft, fixture } from "../../../packages/ai-orchestrator/test/fixture.js";
import type { Generate } from "./generation-client.js";
import { MorphCoordinator } from "./morph.js";

async function setup() {
  const input = await fixture(),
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
    capturePage: () => ({ ...document, url: source.url, contents: {} }),
    isMorph: () => true,
    setMorph: vi.fn(),
    execute: vi.fn(),
  };
  const context = {
    valid: vi.fn(() => true),
    status: async () => ({ snapshots: [source] }),
    collection: vi.fn(),
    inspect: async () => ({ pack }),
    resolves: vi.fn(async () => true),
  };
  const capture = {
    capture: async () => ({ status: "captured", graph: { captureId: key.captureId } }),
    observe: vi.fn(async ({ enabled }: { enabled: boolean }) => ({ active: enabled })),
    cancel: vi.fn(),
    loadMore: vi.fn(async () => ({ newRecords: 4, stopReason: "max-attempts" })),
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
  };
  const coordinator = new MorphCoordinator(
    ports as unknown as ConstructorParameters<typeof MorphCoordinator>[0],
  );
  const action = { ...document, generationId, captureRevision, eventId: crypto.randomUUID() };
  return {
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
