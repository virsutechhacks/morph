import type { AnalysisEvent, AnalysisRequest } from "@morph/contracts";
import { expect, test, vi } from "vitest";
import { ground } from "../../../packages/ai-orchestrator/src/planning.js";
import { project } from "../../../packages/ai-orchestrator/src/projection.js";
import { metrics } from "../../../packages/ai-orchestrator/src/usage.js";
import { draft, fixture } from "../../../packages/ai-orchestrator/test/fixture.js";
import { AnalysisCoordinator, matches } from "./analysis.js";
import { analysisClient } from "./analysis-client.js";

async function setup() {
  const input = await fixture();
  const { pack, generationId } = input;
  const request: AnalysisRequest = {
    generationId,
    requestId: pack.requestId,
    consent: true,
    context: { objective: pack.objective, sources: pack.sources.map((s) => s.key) },
  };
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<AbortSignal>();
  const plan = ground(input, project(pack), draft);
  const completed: AnalysisEvent = {
    state: "completed",
    generationId,
    requestId: pack.requestId,
    plan,
    metrics: {
      ...metrics("google/gemini-3.6-flash-free"),
      evidence: "verified",
      attempts: 1,
      consumed: 1,
    },
  };
  const ports = {
    inspect: vi.fn(async () => ({ pack })),
    current: vi.fn(() => true),
    resolve: vi.fn(async () => true),
    eligible: vi.fn(async () => true),
    progress: vi.fn(),
    analyze: vi.fn(async (_: unknown, signal: AbortSignal) => {
      started.resolve(signal);
      await gate.promise;
      return completed;
    }),
  };
  return {
    input,
    request,
    ports,
    coordinator: new AnalysisCoordinator(ports),
    start: started.promise,
    release: () => gate.resolve(),
    completed,
  };
}
test("duplicates share one call, bind separate identities and cancel independently", async () => {
  const { request, ports, coordinator, start, release } = await setup();
  const first = coordinator.start(request);
  const generationId = crypto.randomUUID();
  const second = coordinator.start({ ...request, generationId });
  const signal = await start;
  expect(coordinator.cancel(request.generationId)).toBe(true);
  expect(await first).toMatchObject({ state: "cancelled" });
  expect(signal.aborted).toBe(false);
  release();
  expect(await second).toMatchObject({
    generationId,
    state: "completed",
    plan: { generationId },
    metrics: { cache: "coalesced" },
  });
  expect(ports.analyze).toHaveBeenCalledTimes(1);
  expect(ports.resolve).toHaveBeenCalledTimes(1);
});
test.each(["navigation", "close", "revision", "cancel", "supersession"])(
  "rejects late responses after %s",
  async (mode) => {
    const { request, ports, coordinator, start, release } = await setup();
    const pending = coordinator.start(request);
    const signal = await start;
    if (mode === "cancel") coordinator.cancel();
    else if (mode === "supersession") {
      const next = coordinator.start({
        ...request,
        generationId: crypto.randomUUID(),
        requestId: "a".repeat(64),
      });
      expect(await next).toMatchObject({ state: "stale" });
    } else {
      ports.current.mockReturnValue(false);
      coordinator.prune();
    }
    expect(await pending).toMatchObject({ state: mode === "cancel" ? "cancelled" : "stale" });
    expect(signal.aborted).toBe(true);
    release();
    expect(ports.resolve).not.toHaveBeenCalled();
  },
);
test("ineligible, unavailable and mismatched citations fail closed", async () => {
  const { ports, coordinator, request, release, completed } = await setup();
  ports.eligible.mockResolvedValueOnce(false);
  expect(await coordinator.start(request)).toMatchObject({
    error: { code: "analysis.ineligible" },
  });
  expect(ports.analyze).not.toHaveBeenCalled();
  release();
  ports.resolve.mockResolvedValueOnce(false);
  expect(await coordinator.start(request)).toMatchObject({ state: "stale" });
  const binding = completed.plan.bindings[0];
  if (!binding) throw new Error("Missing reference");
  binding.reference.snapshotId = crypto.randomUUID();
  expect(await coordinator.start(request)).toMatchObject({
    error: { code: "analysis.invalid_evidence" },
  });
});
test("loopback client rejects out-of-order and cross-request frames", async () => {
  const { input, completed } = await setup();
  for (const event of [completed, { ...completed, generationId: crypto.randomUUID() }]) {
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response(`data: ${JSON.stringify(event)}\n\n`, {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    try {
      await expect(
        analysisClient(1, "fixture")(
          input,
          new AbortController().signal,
          () => {},
          async () => {},
        ),
      ).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  }
});

test("main accepts a grounded plan v2 and rejects unregistered media or unsupplied requirements", async () => {
  const input = await fixture("Orchid flowers", 1, "flowers: growth, and why it matters", 3, 0, 2);
  const requirements = input.pack.requirements ?? [];
  expect(requirements.length).toBeGreaterThan(1);
  const v2 = {
    ...draft,
    pattern: "explainer" as const,
    primary: ["e2"],
    stages: ["e1", "e3"],
    media: ["m1"],
    coverage: requirements.map((r, i) => ({
      requirement: r.id,
      status: i ? ("unsupported" as const) : ("supported" as const),
      evidence: i ? [] : ["e3"],
    })),
  };
  const plan = ground(input, project(input.pack), v2);
  expect(plan.version).toBe(2);
  expect(matches(plan, input.pack, input.generationId)).toBe(true);
  for (const intent of [
    { ...plan.intent, media: ["m9"] },
    {
      ...plan.intent,
      coverage: [{ requirement: "r5", status: "supported" as const, evidence: ["e1"] }],
    },
    {
      ...plan.intent,
      coverage: [{ requirement: "r1", status: "supported" as const, evidence: [] }],
    },
    { ...plan.intent, primary: [], stages: [], coverage: [], media: [] },
  ])
    expect(matches({ ...plan, intent }, input.pack, input.generationId)).toBe(false);
});
