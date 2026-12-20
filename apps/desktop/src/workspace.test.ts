import {
  type Evidence,
  type GenerationFrame,
  libraryVersion,
  type WorkspaceCommand,
  type WorkspaceEvent,
  type WorkspaceInput,
} from "@morph/contracts";
import { expect, test, vi } from "vitest";
import { ground } from "../../../packages/ai-orchestrator/src/planning.js";
import { project } from "../../../packages/ai-orchestrator/src/projection.js";
import { metrics } from "../../../packages/ai-orchestrator/src/usage.js";
import { draft, fixture } from "../../../packages/ai-orchestrator/test/fixture.js";
import type { Generate } from "./generation-client.js";
import { ObservationLeases } from "./leases.js";
import { WorkspaceCoordinator } from "./workspace.js";

const program =
  'root = Stack([SourceSection(1,[Paragraph("e1")]),SourceSection(2,[Paragraph("e3")])])';
async function setup(options: { table?: number; extra?: boolean; images?: number } = {}) {
  const input = await fixture(
    "Orchid flowers",
    2,
    "flowers",
    2,
    options.table ?? 0,
    options.images ?? 0,
  );
  const { pack, generationId } = input;
  const infos = pack.sources;
  const docs = infos.map(({ key, url }) => ({
    tabId: key.tabId,
    pageInstanceId: key.pageInstanceId,
    navigationEpoch: key.navigationEpoch,
    url,
    lifecycle: "ready",
    contents: {},
  }));
  // An unrelated open tab that the workspace must never read.
  const pages = new Map(
    [...docs, { ...docs[0], tabId: "tab_unrelated0", url: "https://example.org/private" }].map(
      (d) => [d.tabId as string, d as (typeof docs)[number] | null],
    ),
  );
  const revoked = new Set<string>();
  const workspaceId = crypto.randomUUID();
  const start: WorkspaceCommand = {
    type: "start",
    workspaceId,
    generationId,
    title: "Orchid research",
    objective: pack.objective,
    consent: true,
    sources: docs.map(({ tabId, pageInstanceId, navigationEpoch }) => ({
      tabId,
      pageInstanceId,
      navigationEpoch,
    })),
  };
  const events: WorkspaceEvent[] = [];
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<AbortSignal>();
  const browser = {
    capturePage: vi.fn((tabId: string) => pages.get(tabId) ?? null),
    execute: vi.fn(),
  };
  const context = {
    valid: vi.fn((key: (typeof infos)[number]["key"]) => {
      const page = pages.get(key.tabId);
      return (
        !revoked.has(key.tabId) &&
        !!page &&
        page.pageInstanceId === key.pageInstanceId &&
        page.navigationEpoch === key.navigationEpoch
      );
    }),
    status: async () => ({ snapshots: infos }),
    // Like the context engine, a pack holds only the requested sources.
    inspect: vi.fn(async ({ sources }: { sources: { tabId: string }[] }) => {
      const keep = infos.filter((i) => sources.some((k) => k.tabId === i.key.tabId));
      return keep.length === infos.length
        ? { pack }
        : {
            pack: {
              ...pack,
              sources: keep,
              records: pack.records.filter((r) =>
                keep.some((k) => k.key.tabId === r.reference.tabId),
              ),
            },
          };
    }),
    resolves: vi.fn(async () => true),
    collection: vi.fn(async (key: (typeof infos)[number]["key"], host: string) => {
      const records = pack.records
        .filter((r) => r.reference.blockId === host && r.reference.tabId === key.tabId)
        .map(({ lexical, headingMatches, rank, score, ...evidence }) => evidence as Evidence);
      const last = records.at(-1) as Evidence;
      return {
        source: infos.find((s) => s.key.tabId === key.tabId),
        host,
        records: options.extra
          ? [...records, { ...last, text: "Captured beyond the pack" }]
          : records,
        limited: false,
      };
    }),
  };
  const observing = new Set<string>();
  const capture = {
    capture: vi.fn(async ({ tabId }: { tabId: string }) => ({
      status: "captured",
      graph: { captureId: infos.find((s) => s.key.tabId === tabId)?.key.captureId },
    })),
    cancel: vi.fn(),
    observation: vi.fn((tabId: string) =>
      observing.has(tabId)
        ? { tabId, pageInstanceId: pages.get(tabId)?.pageInstanceId, active: true }
        : null,
    ),
    observe: vi.fn(async ({ tabId, enabled }: { tabId: string; enabled: boolean }) => {
      if (enabled) observing.add(tabId);
      else observing.delete(tabId);
      return { tabId, active: enabled };
    }),
  };
  const leases = new ObservationLeases(capture as never);
  const eligible = vi.fn(async () => true);
  let failure: string | null = null;
  const workspace: Generate<WorkspaceInput> = vi.fn(async (request, signal, send) => {
    const base = {
      generationId,
      key: infos[0]?.key,
      requestId: pack.requestId,
      scopeFingerprint: pack.scopeFingerprint,
      library: libraryVersion,
    } as GenerationFrame;
    await send({ ...base, sequence: 1, state: "analyzing" } as GenerationFrame);
    if (failure) {
      await send({
        ...base,
        sequence: 2,
        state: "failed",
        error: {
          code: "gateway.provider_error",
          message: failure,
          source: "gateway",
          retryable: false,
        },
      } as GenerationFrame);
      return;
    }
    await send({
      ...base,
      sequence: 2,
      state: "review",
      plan: ground(request, project(request.pack, request.collections), draft),
    } as GenerationFrame);
    entered.resolve(signal);
    await gate.promise;
    await send({
      ...base,
      sequence: 3,
      state: "completed",
      program,
      metrics: {
        analysis: metrics("google/gemini-3.6-flash-free"),
        model: "google/gemini-4-hydrogen-free",
        usage: null,
        consumed: 2,
        durationMs: 1,
      },
    } as GenerationFrame);
  });
  const api = {
    state: {
      state: "ready",
      health: {
        gatewayCredential: "configured",
        workspacePaused: false,
        models: {
          generation: "google/gemini-4-hydrogen-free",
          analysis: "google/gemini-3.6-flash-free",
        },
      },
    },
    workspace,
  };
  const coordinator = new WorkspaceCoordinator({
    browser,
    title: () => "Orchids",
    capture,
    leases,
    context,
    api,
    eligible,
    emit: (e: WorkspaceEvent) => events.push(e),
  } as unknown as ConstructorParameters<typeof WorkspaceCoordinator>[0]);
  return {
    input,
    pack,
    start,
    events,
    gate,
    entered,
    browser,
    context,
    capture,
    pages,
    revoked,
    api,
    workspace,
    coordinator,
    fail: (text: string) => {
      failure = text;
    },
  };
}
const completed = (events: WorkspaceEvent[]) =>
  vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));

test("reads only the selected tabs, pins both and keeps their evidence separate", async () => {
  const { coordinator, start, events, gate, capture, context, workspace } = await setup();
  await coordinator.command(start);
  gate.resolve();
  await completed(events);
  const tabs = capture.capture.mock.calls.map(([r]) => r.tabId);
  expect(tabs.sort()).toEqual(
    start.type === "start" ? start.sources.map((s) => s.tabId).sort() : [],
  );
  expect(tabs).not.toContain("tab_unrelated0");
  expect(context.inspect.mock.calls[0]?.[0].sources).toHaveLength(2);
  const last = events.at(-1);
  expect(last?.sources.map((s) => [s.status, s.evidence])).toEqual([
    ["captured", 2],
    ["captured", 2],
  ]);
  expect(last?.program).toBe(program);
  expect(vi.mocked(workspace)).toHaveBeenCalledOnce();
  expect(coordinator.list()[0]).toMatchObject({ state: "completed", program });
});

test("an observed current pin is reused instead of capturing a new revision", async () => {
  const { coordinator, start, events, gate, capture } = await setup();
  if (start.type !== "start") throw new Error();
  for (const s of start.sources) await capture.observe({ tabId: s.tabId, enabled: true });
  capture.observe.mockClear();
  await coordinator.command(start);
  gate.resolve();
  await completed(events);
  expect(capture.capture).not.toHaveBeenCalled();
});

test("a closed selection pauses for confirmation and never generates with fewer sources by itself", async () => {
  const { coordinator, start, events, gate, pages, context, capture, workspace } = await setup();
  if (start.type !== "start") throw new Error();
  const closed = start.sources[1]?.tabId as string;
  pages.set(closed, null);
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("confirming"));
  const waiting = events.at(-1);
  expect(waiting?.message).toMatch(/is unavailable\. Continue with 1 of 2 sources/);
  expect(waiting?.sources[1]).toMatchObject({ status: "closed", key: null });
  expect(waiting?.sources[0]).toMatchObject({ status: "captured" });
  // Waiting reads nothing more and sends nothing.
  await new Promise((resolve) => setImmediate(resolve));
  expect(context.inspect).not.toHaveBeenCalled();
  expect(vi.mocked(workspace)).not.toHaveBeenCalled();
  expect(capture.capture).toHaveBeenCalledOnce();
  // Only an explicit decision continues, and only once.
  await coordinator.command({ ...start, type: "continue" } as never);
  await expect(coordinator.command({ ...start, type: "continue" } as never)).rejects.toThrow(
    /Nothing is waiting/,
  );
  gate.resolve();
  await vi.waitFor(() => expect(vi.mocked(workspace)).toHaveBeenCalledOnce());
  expect(events.some((e) => e.message === "Continuing with 1 of 2 sources…")).toBe(true);
  expect(context.inspect.mock.calls[0]?.[0].sources).toHaveLength(1);
  // Only the kept source reaches the model; the unavailable one keeps its status and reason.
  expect(vi.mocked(workspace).mock.calls[0]?.[0].pack.sources).toHaveLength(1);
  expect(events.at(-1)?.sources[1]).toMatchObject({
    status: "closed",
    reason: "The tab was closed.",
  });
});

test("stopping at the confirmation sends nothing, and a kept source that changes makes it stale", async () => {
  for (const outcome of ["cancel", "stale"] as const) {
    const { coordinator, start, events, pages, revoked, workspace } = await setup();
    if (start.type !== "start") throw new Error();
    pages.set(start.sources[1]?.tabId as string, null);
    await coordinator.command(start);
    await vi.waitFor(() => expect(events.at(-1)?.state).toBe("confirming"));
    if (outcome === "cancel")
      await coordinator.command({
        type: "cancel",
        workspaceId: start.workspaceId,
        generationId: start.generationId,
      });
    else {
      revoked.add(start.sources[0]?.tabId as string);
      coordinator.prune();
    }
    await new Promise((resolve) => setImmediate(resolve));
    expect(events.at(-1)?.state).toBe(outcome === "cancel" ? "cancelled" : "stale");
    expect(vi.mocked(workspace)).not.toHaveBeenCalled();
    await expect(coordinator.command({ ...start, type: "continue" } as never)).rejects.toThrow();
  }
});

test("navigation during capture is named and waits for confirmation", async () => {
  const { coordinator, start, events, capture, pages } = await setup();
  if (start.type !== "start") throw new Error();
  const moved = start.sources[0]?.tabId as string;
  capture.capture.mockImplementationOnce(async ({ tabId }) => {
    const page = pages.get(tabId);
    if (page) pages.set(tabId, { ...page, navigationEpoch: page.navigationEpoch + 1 });
    return { status: "captured", graph: { captureId: "cap_moved" } };
  });
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("confirming"));
  expect(events.at(-1)?.sources.find((s) => s.tabId === moved)?.status).toBe("navigated");
  expect(events.at(-1)?.message).toContain("moved to another page");
});

test("a confirming workspace blocks another start until the user decides", async () => {
  const { coordinator, start, events, pages } = await setup();
  if (start.type !== "start") throw new Error();
  pages.set(start.sources[1]?.tabId as string, null);
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("confirming"));
  await expect(
    coordinator.command({
      ...start,
      workspaceId: crypto.randomUUID(),
      generationId: crypto.randomUUID(),
    }),
  ).rejects.toThrow(/still generating/);
});

test.each(["closure", "update", "cancel", "observation"] as const)(
  "%s during generation stops it and ignores the late completion",
  async (reason) => {
    const { coordinator, start, events, gate, entered, pages, revoked } = await setup();
    if (start.type !== "start") throw new Error();
    const tab = start.sources[1]?.tabId as string;
    await coordinator.command(start);
    const signal = await entered.promise;
    if (reason === "closure") pages.set(tab, null);
    if (reason === "update") revoked.add(tab);
    if (reason === "cancel")
      await coordinator.command({
        type: "cancel",
        workspaceId: start.workspaceId,
        generationId: start.generationId,
      });
    if (reason === "observation") coordinator.observationEnded(tab);
    coordinator.prune();
    expect(signal.aborted).toBe(true);
    gate.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    expect(events.at(-1)?.state).toBe(reason === "cancel" ? "cancelled" : "stale");
    expect(events.some((e) => e.state === "completed")).toBe(false);
    if (reason === "closure") expect(events.at(-1)?.sources[1]?.status).toBe("closed");
  },
);

test("a completed workspace turns stale without regenerating and keeps its program", async () => {
  const { coordinator, start, events, gate, revoked, workspace } = await setup();
  if (start.type !== "start") throw new Error();
  await coordinator.command(start);
  gate.resolve();
  await completed(events);
  revoked.add(start.sources[0]?.tabId as string);
  coordinator.prune();
  expect(events.at(-1)).toMatchObject({ state: "stale" });
  expect(events.at(-1)?.sources[0]?.status).toBe("updated");
  expect(coordinator.list()[0]).toMatchObject({ state: "stale", program });
  expect(vi.mocked(workspace)).toHaveBeenCalledOnce();
});

test("Gateway failure is reported and releases the observers", async () => {
  const { coordinator, start, events, capture, fail } = await setup();
  fail("The provider is unavailable.");
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("failed"));
  expect(events.at(-1)?.message).toBe("The provider is unavailable.");
  expect(capture.observe.mock.calls.filter(([r]) => !r.enabled)).toHaveLength(2);
});

test("paused generation and the session limit refuse before any capture", async () => {
  const { coordinator, start, events, api, capture, gate } = await setup();
  api.state.health.workspacePaused = true;
  await coordinator.command(start);
  await vi.waitFor(() => expect(events.at(-1)?.state).toBe("failed"));
  expect(events.at(-1)?.message).toBe("Comparing tabs is paused for now.");
  expect(capture.capture).not.toHaveBeenCalled();
  api.state.health.workspacePaused = false;
  gate.resolve();
  for (let n = 1; n < 8; n++) {
    await coordinator.command({
      ...start,
      workspaceId: crypto.randomUUID(),
      generationId: crypto.randomUUID(),
    });
    await vi.waitFor(() => expect(events.at(-1)?.state).toBe("completed"));
  }
  await expect(
    coordinator.command({
      ...start,
      workspaceId: crypto.randomUUID(),
      generationId: crypto.randomUUID(),
    }),
  ).rejects.toThrow(/eight/);
});

test("opens approved destinations once, including collection members, and rejects others", async () => {
  const { coordinator, start, events, gate, browser, revoked } = await setup({
    table: 3,
    extra: true,
  });
  if (start.type !== "start") throw new Error();
  await coordinator.command(start);
  gate.resolve();
  await completed(events);
  const collections = events.find((e) => e.collections)?.collections ?? [];
  expect(collections.map((c) => c.alias)).toEqual(["c1", "c2"]);
  const member = `c1:${collections[0]?.records.length}`;
  const base = {
    type: "open",
    workspaceId: start.workspaceId,
    generationId: start.generationId,
    destination: "source",
  } as const;
  const open = { ...base, eventId: crypto.randomUUID(), alias: member };
  await coordinator.command(open);
  expect(browser.execute).toHaveBeenCalledWith({
    type: "tab.create",
    input: "https://example.org/flowers?view=plants",
    activate: true,
  });
  await expect(coordinator.command(open)).rejects.toThrow();
  await expect(
    coordinator.command({ ...base, eventId: crypto.randomUUID(), alias: "c9:1" }),
  ).rejects.toThrow();
  await expect(
    coordinator.command({ ...base, eventId: crypto.randomUUID(), alias: "e99" }),
  ).rejects.toThrow();
  revoked.add(start.sources[0]?.tabId as string);
  await expect(
    coordinator.command({ ...base, eventId: crypto.randomUUID(), alias: "e1" }),
  ).rejects.toThrow();
  expect(browser.execute).toHaveBeenCalledOnce();
});

test("observation leases keep a shared observer until its last owner releases it", async () => {
  let active: { tabId: string; pageInstanceId: number; active: boolean } | null = null;
  const capture = {
    observation: () => active,
    observe: vi.fn(async (r: { tabId: string; pageInstanceId: number; enabled: boolean }) => {
      active = r.enabled
        ? { tabId: r.tabId, pageInstanceId: r.pageInstanceId, active: true }
        : null;
      return { tabId: r.tabId, pageInstanceId: r.pageInstanceId, active: r.enabled };
    }),
  };
  const leases = new ObservationLeases(capture as never);
  const request = { tabId: "tab_shared00", pageInstanceId: 1, enabled: true };
  await leases.for("morph").observe(request);
  await leases.for("workspace:a").observe(request);
  expect(capture.observe).toHaveBeenCalledOnce();
  await leases.for("morph").observe({ ...request, enabled: false });
  expect(active).not.toBeNull();
  await leases.for("workspace:a").observe({ ...request, pageInstanceId: 0, enabled: false });
  expect(active).not.toBeNull();
  await leases.for("workspace:a").observe({ ...request, enabled: false });
  expect(active).toBeNull();
  expect(capture.observe).toHaveBeenCalledTimes(2);
});

test("workspace images resolve only for the current generation, from their own source (P14H)", async () => {
  const { coordinator, start, gate, events, context, pack } = await setup({ images: 2 });
  const media = {
    resolve: vi.fn(async (_snapshot: string, asset: { id: string }) => ({
      status: "ready" as const,
      asset: asset.id,
      dataUrl: "data:image/png;base64,AAAA",
      width: 1,
      height: 1,
    })),
  };
  Object.assign((coordinator as unknown as { ports: object }).ports, { media });
  await coordinator.command(start);
  gate.resolve();
  await completed(events);
  // Registered images were requested once while the workspace generated (prefetch).
  expect(media.resolve.mock.calls.length).toBeGreaterThan(0);
  const generationId = start.type === "start" ? start.generationId : "";
  const request = { workspaceId: start.workspaceId, generationId, asset: "m1" };
  expect(await coordinator.media(request)).toMatchObject({ status: "ready", asset: "m1" });
  // The images were appended to the second source: they resolve from that source's snapshot.
  const image = pack.records.find((r) => r.kind === "image");
  expect(media.resolve).toHaveBeenLastCalledWith(
    image?.reference.snapshotId,
    expect.objectContaining({ id: "m1" }),
  );
  expect(image?.reference.snapshotId).toBe(pack.sources[1]?.key.snapshotId);
  const served = media.resolve.mock.calls.length;
  // Unregistered ids, other generations and other workspaces never resolve.
  expect(await coordinator.media({ ...request, asset: "m9" })).toMatchObject({
    reason: "unregistered",
  });
  for (const other of [
    { ...request, generationId: crypto.randomUUID() },
    { ...request, workspaceId: crypto.randomUUID() },
  ])
    expect(await coordinator.media(other)).toMatchObject({ reason: "stale" });
  // Revoked image evidence or an invalid pin is stale, never substituted.
  context.resolves.mockResolvedValueOnce(false);
  expect(await coordinator.media(request)).toMatchObject({ reason: "stale" });
  context.valid.mockReturnValue(false);
  expect(await coordinator.media(request)).toMatchObject({ reason: "stale" });
  expect(media.resolve.mock.calls.length).toBe(served);
});
