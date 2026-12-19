import { isDeepStrictEqual } from "node:util";
import {
  type AnalysisEvent,
  type AnalysisRequest,
  type ContextPack,
  type DurableReference,
  MorphError,
  mediaRegistry,
  type SemanticPlan,
  type SnapshotKey,
} from "@morph/contracts";
import type { Analyze } from "./analysis-client.js";

interface Ports {
  inspect: (request: AnalysisRequest["context"]) => Promise<{ pack: ContextPack }>;
  current: (key: SnapshotKey) => boolean;
  eligible: (source: ContextPack["sources"][number]) => Promise<boolean>;
  resolve: (reference: DurableReference) => Promise<boolean>;
  analyze: Analyze;
  progress: (event: AnalysisEvent) => void;
}

export function matches(plan: SemanticPlan, pack: ContextPack, generationId: string) {
  if (
    plan.generationId !== generationId ||
    plan.requestId !== pack.requestId ||
    plan.scopeFingerprint !== pack.scopeFingerprint ||
    plan.objective !== pack.objective ||
    plan.truncated !== pack.truncated ||
    !isDeepStrictEqual(plan.sources, pack.sources) ||
    !isDeepStrictEqual(plan.limitations, pack.limitations) ||
    !isDeepStrictEqual(plan.excluded, pack.excluded)
  )
    return false;
  const grouped = new Set(plan.intent.groups.flatMap((group) => group.evidence));
  if (
    plan.intent.relationships.some(
      (r) => !grouped.has(r.left) || !grouped.has(r.right) || r.left === r.right,
    )
  )
    return false;
  // Plan v2 (P14D) also binds primary, stage and coverage evidence and each selected image.
  // Media ids must be registered in this pack and requirement ids supplied by it.
  const assets = new Map(mediaRegistry(pack.records).map((a) => [a.id, a.alias]));
  const requirements = new Set(pack.requirements?.map((r) => r.id) ?? []);
  const { primary = [], stages = [], media = [], coverage = [] } = plan.intent;
  if (
    media.some((id) => !assets.has(id)) ||
    coverage.some(
      (c) =>
        !requirements.has(c.requirement) || (c.status === "unsupported") !== !c.evidence.length,
    ) ||
    new Set(coverage.map((c) => c.requirement)).size !== coverage.length
  )
    return false;
  const used = new Set([
    ...grouped,
    ...primary,
    ...stages,
    ...coverage.flatMap((c) => c.evidence),
    ...media.flatMap((id) => assets.get(id) ?? []),
  ]);
  return (
    plan.bindings.every(({ alias, reference, field }) => {
      const [recordIndex, fieldIndex] = alias.slice(1).split(".");
      const record = pack.records[Number(recordIndex) - 1];
      return (
        used.delete(alias) &&
        record &&
        isDeepStrictEqual(record.reference, reference) &&
        (field === null
          ? fieldIndex === undefined
          : fieldIndex === String(field) && !!record.fields[field]?.text?.trim())
      );
    }) && used.size === 0
  );
}

type Listener = (event: AnalysisEvent) => void;
class Operation {
  readonly controller = new AbortController();
  readonly listeners = new Map<string, Listener>();
  readonly start = performance.now();
  latest: AnalysisEvent;
  constructor(
    readonly request: AnalysisRequest,
    private readonly ports: Ports,
  ) {
    this.latest = {
      state: "queued",
      generationId: request.generationId,
      requestId: request.requestId,
      metrics: null,
    };
  }
  current() {
    return this.request.context.sources.every(this.ports.current);
  }
  subscribe(id: string) {
    return new Promise<AnalysisEvent>((resolve) => {
      this.listeners.set(id, resolve);
      this.ports.progress(this.forListener(this.latest, id));
    });
  }
  private forListener(event: AnalysisEvent, generationId: string): AnalysisEvent {
    const metrics = event.metrics
      ? { ...event.metrics, durationMs: performance.now() - this.start }
      : null;
    if (metrics && generationId !== this.request.generationId) metrics.cache = "coalesced";
    if (event.state === "completed")
      return {
        ...event,
        metrics: metrics ?? event.metrics,
        generationId,
        plan: { ...event.plan, generationId },
      };
    return { ...event, metrics, generationId };
  }
  private progress = (event: AnalysisEvent) => {
    if (this.controller.signal.aborted) return;
    this.latest = event;
    for (const id of this.listeners.keys()) this.ports.progress(this.forListener(event, id));
  };
  finish(event: AnalysisEvent, id?: string) {
    for (const [key, resolve] of this.listeners) {
      if (id && id !== key) continue;
      this.listeners.delete(key);
      resolve(this.forListener(event, key));
    }
    if (!this.listeners.size) this.controller.abort();
  }
  stop(
    state: "cancelled" | "stale" | "failed",
    message: string,
    id?: string,
    code: MorphError["code"] = state === "failed"
      ? "api.unavailable"
      : state === "stale"
        ? "analysis.stale"
        : "analysis.cancelled",
  ) {
    this.finish(
      {
        state,
        generationId: this.request.generationId,
        requestId: this.request.requestId,
        metrics: this.latest.metrics,
        error: { code, message, source: "desktop", retryable: state === "failed" },
      },
      id,
    );
  }
  async run() {
    const { request, ports } = this;
    const { signal } = this.controller;
    const timer = setTimeout(
      () => this.stop("failed", "Analysis deadline reached.", undefined, "analysis.timeout"),
      40000,
    );
    const stale = () => this.stop("stale", "The selected capture changed. Build a new context.");
    try {
      const { pack } = await ports.inspect(request.context);
      if (
        pack.requestId !== request.requestId ||
        pack.objective !== request.context.objective ||
        !isDeepStrictEqual(
          pack.sources.map((s) => s.key),
          request.context.sources,
        )
      )
        return stale();
      const recheck = async () => {
        signal.throwIfAborted();
        if (!this.current()) {
          stale();
          signal.throwIfAborted();
        }
        const allowed = await Promise.all(pack.sources.map(ports.eligible));
        signal.throwIfAborted();
        if (!this.current()) stale();
        else if (!allowed.every(Boolean))
          this.stop(
            "failed",
            "Only eligible public pages can be sent to Gateway.",
            undefined,
            "analysis.ineligible",
          );
        signal.throwIfAborted();
      };
      await recheck();
      const result = await ports.analyze(
        { generationId: request.generationId, consent: true, pack },
        signal,
        this.progress,
        recheck,
      );
      signal.throwIfAborted();
      if (!this.current()) return stale();
      if (result.state === "completed") {
        if (!matches(result.plan, pack, request.generationId))
          return this.stop(
            "failed",
            "Plan did not match this context.",
            undefined,
            "analysis.invalid_evidence",
          );
        const checked = new Set<string>();
        for (const { reference } of result.plan.bindings) {
          const key = reference.snapshotId + reference.evidenceId;
          if (checked.has(key)) continue;
          signal.throwIfAborted();
          if (!(await ports.resolve(reference))) return stale();
          checked.add(key);
        }
        await recheck();
        if (!this.current()) return stale();
      }
      this.finish(result);
    } catch (error) {
      if (signal.aborted) return;
      if (!this.current() || (error instanceof MorphError && error.code === "capture.stale"))
        return stale();
      this.stop("failed", "Analysis unavailable. Browsing is unaffected.");
    } finally {
      clearTimeout(timer);
    }
  }
}

// One development inspector. Replacing its selection supersedes the previous operation.
// Duplicate subscribers share work but cancel independently.
export class AnalysisCoordinator {
  #job: Operation | undefined;
  constructor(private readonly ports: Ports) {}
  start(request: AnalysisRequest) {
    const job = this.#job;
    if (job?.listeners.size) {
      if (job.listeners.has(request.generationId) || job.listeners.size >= 8)
        throw new MorphError({
          code: "analysis.busy",
          message: "Analysis request already active.",
          source: "desktop",
          retryable: false,
        });
      if (
        job.request.requestId === request.requestId &&
        isDeepStrictEqual(job.request.context, request.context)
      )
        return job.subscribe(request.generationId);
      job.stop("stale", "Superseded by a new analysis.");
    }
    const next = new Operation(request, this.ports);
    this.#job = next;
    const pending = next.subscribe(request.generationId);
    void next.run().finally(() => {
      if (this.#job === next) this.#job = undefined;
    });
    return pending;
  }
  cancel(id?: string) {
    const job = this.#job;
    if (!job?.listeners.size || (id && !job.listeners.has(id))) return false;
    job.stop("cancelled", "Analysis cancelled.", id);
    return true;
  }
  prune() {
    if (this.#job?.listeners.size && !this.#job.current())
      this.#job.stop("stale", "Selected source changed or closed.");
  }
}
