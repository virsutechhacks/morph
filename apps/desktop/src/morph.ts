import { randomUUID } from "node:crypto";
import { destination, resolveItem } from "@morph/action-engine";
import { type CaptureService, urlEligibility } from "@morph/capture-engine";
import {
  automaticObjective,
  type ContextPack,
  contextPackSchema,
  type Evidence,
  type LocalCollection,
  libraryVersion,
  type MediaRequest,
  type MediaResult,
  type MorphCommand,
  MorphError,
  type MorphEvent,
  mediaRegistry,
  type SnapshotInfo,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import { validateProgram } from "@morph/openui-runtime/validate";
import { projectEvidence } from "@morph/page-graph";
import type { ApiSupervisor } from "./api-supervisor.js";
import type { BrowserController } from "./browser/controller.js";
import { gatherCollections } from "./collections.js";
import type { LocalContext } from "./context.js";
import type { MediaResolver } from "./media.js";
import { rebaseRecords } from "./rebase.js";

type Start = Extract<MorphCommand, { type: "start" }>;
interface Ports {
  browser: Pick<
    BrowserController,
    "capturePage" | "activeTabId" | "isMorph" | "setMorph" | "execute"
  >;
  capture: Pick<CaptureService, "capture" | "loadMore" | "cancel" | "observe" | "latest">;
  context: Pick<
    LocalContext,
    "inspect" | "status" | "valid" | "resolves" | "collection" | "pinned"
  >;
  api: Pick<ApiSupervisor, "state" | "generate">;
  eligible: (source: SnapshotInfo) => Promise<boolean>;
  emit: (event: MorphEvent) => void;
  /** Resolves registered source images (P14D). Absent in tests that do not display media. */
  media?: Pick<MediaResolver, "resolve" | "forget" | "carry">;
  /** Auto Morph: the page passed capture and has relevant content. */
  onEligible?: (tabId: string) => void;
}
/** An AD-51 benchmark candidate, revalidated against this job's pinned pack. */
function checkedBenchmark(
  benchmark: NonNullable<MorphEvent["benchmark"]>,
  pack: ContextPack,
  key: SnapshotKey,
  collections: readonly { alias: string; source: number; available: number; host?: string }[],
): NonNullable<MorphEvent["benchmark"]> {
  if (!benchmark.program) return benchmark;
  try {
    const scope = { sources: [key], collections };
    if (validateProgram(benchmark.program, pack.records, true, scope) === benchmark.program)
      return benchmark;
  } catch {
    // Reported below as an invalid candidate.
  }
  return { ...benchmark, program: null, error: "generation.invalid" };
}
function deny(message: string): never {
  throw new MorphError({
    code: "browser.invalid_operation",
    source: "desktop",
    retryable: false,
    message,
  });
}
class Job {
  readonly abort = new AbortController();
  readonly events = new Set<string>();
  key?: SnapshotKey;
  pack?: ContextPack;
  intent?: MorphEvent["intent"];
  collections: LocalCollection[] = [];
  // One validated session entry per live tab. Refresh always replaces it.
  cache?: { identity: string; program: string };
  identity() {
    const settings = this.settings();
    return settings && this.key ? JSON.stringify([this.key, settings]) : null;
  }
  /** Everything but the snapshot: a rebase onto a newer capture keeps these (P14G). */
  settings() {
    const state = this.ports.api.state;
    if (state.state !== "ready" || !this.pack) return null;
    return JSON.stringify([
      this.pack.requestId,
      this.request.objective,
      state.health.models.analysis,
      state.health.models.generation,
      libraryVersion,
    ]);
  }
  sequence = 0;
  state: MorphEvent["state"] = "capturing";
  observing = false;
  /**
   * P14G atomic refinement: the completed result this request would replace. It stays intact
   * until this request completes and passes validation, and is restored if it does not.
   */
  previous?: Job;
  /** Called by stop() when a previous result should be shown again. */
  onRestore?: (previous: Job, state: "cancelled" | "stale" | "failed", message: string) => void;
  constructor(
    readonly request: Start,
    private ports: Ports,
    /** Started by Auto Morph rather than a direct request (AD-47). */
    readonly automatic = false,
  ) {}
  get running() {
    return (
      !this.abort.signal.aborted &&
      ["capturing", "analyzing", "generating", "streaming"].includes(this.state)
    );
  }
  /** A completed result whose pinned snapshot, models and library are all still current. */
  get reusable() {
    return (
      !this.abort.signal.aborted &&
      this.state === "completed" &&
      !!this.cache &&
      !!this.key &&
      this.ports.context.valid(this.key) &&
      this.cache.identity === this.identity()
    );
  }
  /**
   * Takes over a reusable result and its page observer from the previous request for the same
   * document, then reports it as completed. No capture and no Gateway request (AD-47).
   */
  reuse(previous: Job) {
    const { key, pack, cache } = previous;
    if (!key || !pack || !cache) return false;
    this.key = key;
    this.pack = pack;
    const identity = this.identity();
    if (!identity || identity !== cache.identity) {
      delete this.key;
      delete this.pack;
      return false;
    }
    if (previous.intent) this.intent = previous.intent;
    this.collections = previous.collections;
    this.observing = previous.observing;
    previous.observing = false;
    previous.abort.abort();
    this.cache = { identity, program: cache.program };
    this.send("capturing", "Checking this page…");
    this.send(
      "completed",
      "This page has not changed since the last result, so it was reused. No request was sent.",
      {
        program: cache.program,
        pack,
        collections: this.collections,
        ...(this.intent ? { intent: this.intent } : {}),
        reused: true,
      },
    );
    return true;
  }
  send(
    state: MorphEvent["state"],
    message: string,
    extra: Pick<
      MorphEvent,
      | "program"
      | "intent"
      | "pack"
      | "collections"
      | "metrics"
      | "diagnostics"
      | "reused"
      | "benchmark"
    > = {},
  ) {
    if (this.abort.signal.aborted) return;
    this.state = state;
    const { tabId, pageInstanceId, navigationEpoch, generationId } = this.request;
    this.ports.emit({
      tabId,
      pageInstanceId,
      navigationEpoch,
      generationId,
      state,
      message,
      sequence: ++this.sequence,
      captureRevision: this.key?.captureRevision ?? 0,
      library: libraryVersion,
      ...(this.automatic ? { automatic: true } : {}),
      ...extra,
    });
  }
  stop(
    state: "cancelled" | "stale" | "failed",
    message: string,
    diagnostics?: MorphEvent["diagnostics"],
    restore = true,
  ) {
    if (this.abort.signal.aborted) return;
    const cancel = this.state === "loading" || this.state === "capturing";
    const previous = restore ? this.previous : undefined;
    delete this.previous;
    // The previous result takes over this request's page observer instead of losing it.
    if (previous) {
      previous.observing = this.observing;
      this.observing = false;
    }
    this.send(state, message, { diagnostics });
    this.abort.abort();
    if (this.key) this.ports.media?.forget(this.key.snapshotId);
    delete this.cache;
    delete this.pack;
    this.collections = [];
    this.events.clear();
    if (cancel) this.ports.capture.cancel(this.request.tabId);
    this.disconnect();
    if (previous) this.onRestore?.(previous, state, message);
  }
  /** Ends a superseded result silently: its successor completed and owns the page now. */
  retire(successor?: SnapshotKey) {
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    if (this.key && this.key.snapshotId !== successor?.snapshotId)
      this.ports.media?.forget(this.key.snapshotId);
    this.observing = false;
    delete this.cache;
    delete this.pack;
    this.collections = [];
    this.events.clear();
  }
  /** Re-establishes observation and verifies the result against a fresh local capture. */
  async reobserve() {
    const { tabId, pageInstanceId } = this.request;
    const { capture } = this.ports;
    try {
      const observing = await capture.observe({ tabId, pageInstanceId, enabled: true });
      if (this.abort.signal.aborted) return false;
      this.observing = observing.active;
      if (!observing.active) return false;
      const outcome = await capture.capture({ tabId, pageInstanceId });
      if (this.abort.signal.aborted || outcome.status !== "captured") return false;
      return await this.rebase();
    } catch {
      return false;
    }
  }
  /**
   * Shows this completed result again after a refinement did not complete (P14G). The page must
   * still be the same document with the same evidence; otherwise the result is reported stale.
   */
  async restore(note: string) {
    const { tabId, pageInstanceId } = this.request;
    if (!this.observing) {
      const observing = await this.ports.capture
        .observe({ tabId, pageInstanceId, enabled: true })
        .catch(() => null);
      this.observing = !!observing?.active;
    }
    if (!this.observing || !(await this.rebase()) || !this.cache || !this.pack) {
      this.stop("stale", "The page changed while refining. Refresh to use the latest evidence.");
      return;
    }
    this.send("completed", note, {
      program: this.cache.program,
      pack: this.pack,
      collections: this.collections,
      ...(this.intent ? { intent: this.intent } : {}),
      reused: true,
    });
  }
  private disconnect() {
    if (!this.observing) return;
    this.observing = false;
    const { tabId, pageInstanceId, navigationEpoch } = this.request;
    const page = this.ports.browser.capturePage(tabId);
    if (page?.pageInstanceId !== pageInstanceId || page.navigationEpoch !== navigationEpoch) return;
    void this.ports.capture
      .observe({ tabId, pageInstanceId, enabled: false })
      .catch(() => performance.mark("morph.observer.disconnect.failed"));
  }
  async verify() {
    this.abort.signal.throwIfAborted();
    const source = this.pack?.sources[0];
    if (
      !source ||
      !this.ports.context.valid(source.key) ||
      !(await this.ports.eligible(source)) ||
      !this.ports.context.valid(source.key)
    ) {
      this.stop("stale", "The source changed or is no longer eligible. Return to Original.");
    }
    this.abort.signal.throwIfAborted();
  }
  #rebasing: Promise<boolean> | undefined;
  /**
   * P14G: carries this job onto a newer capture of the same document when every record and
   * collection member it relies on is materially unchanged there. Page activity that does not
   * touch that evidence (a banner, a lazy image, a widget) no longer makes a result stale, and
   * no request is sent. Navigation, removal or any change to used evidence still does.
   */
  rebase(): Promise<boolean> {
    const pending =
      this.#rebasing ??
      this.#rebase().finally(() => {
        this.#rebasing = undefined;
      });
    this.#rebasing = pending;
    return pending;
  }
  /**
   * The newer capture this job could move to: same document, a later revision, and the capture
   * service's latest graph for it. Checked synchronously so a navigation or a lost pin stays stale
   * at once.
   */
  successor() {
    const { key, pack } = this;
    const { context, capture } = this.ports;
    if (!key || !pack || this.abort.signal.aborted) return null;
    const next = context.pinned(key.tabId);
    const graph = capture.latest(key.tabId, key.pageInstanceId);
    if (
      !next ||
      !graph ||
      next.sessionId !== key.sessionId ||
      next.pageInstanceId !== key.pageInstanceId ||
      next.navigationEpoch !== key.navigationEpoch ||
      next.captureRevision <= key.captureRevision ||
      graph.captureId !== next.captureId ||
      graph.source.captureRevision !== next.captureRevision
    )
      return null;
    return { key, pack, next, graph };
  }
  async #rebase(): Promise<boolean> {
    // A newer revision may arrive while one is checked: follow it, a bounded number of times.
    for (let round = 0; round < 4; round++) {
      const tried = this.ports.context.pinned(this.request.tabId);
      if (await this.#attempt()) return true;
      const now = this.ports.context.pinned(this.request.tabId);
      if (!now || !tried || sameSnapshot(now, tried) || !this.successor()) return false;
    }
    return false;
  }
  async #attempt(): Promise<boolean> {
    const { context } = this.ports;
    if (this.key && context.valid(this.key)) return true;
    const found = this.successor();
    if (!found) return false;
    const { key, pack, next, graph } = found;
    let fresh: Evidence[];
    try {
      fresh = [...projectEvidence(graph, next)];
    } catch {
      return false;
    }
    const records = rebaseRecords(pack.records, fresh, next);
    if (!records) return false;
    // The newer snapshot must be written before its references can be resolved.
    let info: Awaited<ReturnType<LocalContext["status"]>>["snapshots"][number] | undefined;
    for (let attempt = 0; attempt < 20 && !info; attempt++) {
      if (this.abort.signal.aborted || !context.valid(next)) return false;
      info = (await context.status().catch(() => null))?.snapshots.find((s) =>
        sameSnapshot(s.key, next),
      );
      if (!info) await new Promise((r) => setTimeout(r, 50));
    }
    if (!info || this.key !== key) return false;
    const collections: LocalCollection[] = [];
    for (const c of this.collections) {
      // Every member must be unchanged, and the newer capture must hold exactly those members.
      const members = rebaseRecords(c.records, fresh, next);
      const host = members?.[0]?.reference.blockId;
      if (!members || !host || members.some((m) => m.reference.blockId !== host)) return false;
      const held = await context.collection(next, host).catch(() => null);
      const same = (a: Evidence[], b: Evidence[]) =>
        a.length === b.length &&
        a.every((r, i) => JSON.stringify(r.reference) === JSON.stringify(b[i]?.reference));
      if (!held || held.limited !== c.limited || !same(members, held.records)) return false;
      collections.push({ ...c, key: next, host, records: members });
    }
    const first = records[0];
    if (first && !(await context.resolves(first.reference))) return false;
    const source = pack.sources[0];
    if (this.abort.signal.aborted || this.key !== key || !context.valid(next) || !source)
      return false;
    const rebased = contextPackSchema.safeParse({ ...pack, sources: [info], records });
    if (!rebased.success) return false;
    const previousIdentity = this.identity();
    this.key = next;
    this.pack = rebased.data;
    this.collections = collections;
    this.ports.media?.carry(key.snapshotId, next.snapshotId);
    if (this.cache && this.cache.identity === previousIdentity) {
      const identity = this.identity();
      if (identity) this.cache = { identity, program: this.cache.program };
    }
    // The view follows the newer snapshot: the same program over the same evidence.
    if (this.state === "completed" && this.cache)
      this.send("completed", "", {
        program: this.cache.program,
        pack: rebased.data,
        collections,
        ...(this.intent ? { intent: this.intent } : {}),
        reused: true,
      });
    else if (["analyzing", "generating", "streaming"].includes(this.state))
      this.send(this.state, "", {
        pack: rebased.data,
        collections,
        ...(this.intent ? { intent: this.intent } : {}),
      });
    return true;
  }
  async run() {
    const { tabId, pageInstanceId, generationId } = this.request;
    let objective = this.request.objective;
    const { api, capture, context } = this.ports;
    const timer = setTimeout(
      () => this.stop("failed", "Morph timed out. Try again from Original."),
      85000,
    );
    try {
      this.send("capturing", "Checking this page…");
      if (api.state.state !== "ready")
        return this.stop(
          "failed",
          "Morph can't reach its local service right now. Browsing still works.",
        );
      if (api.state.health.gatewayCredential !== "configured")
        return this.stop(
          "failed",
          "Morph isn't set up in this build, so it can't build interfaces. Continue in Original.",
        );
      if (api.state.health.generationPaused)
        return this.stop("failed", "Morph is paused for now. Continue in Original.");
      const outcome = await capture.capture({ tabId, pageInstanceId });
      this.abort.signal.throwIfAborted();
      if (outcome.status === "ineligible")
        return this.stop("failed", "This page is ineligible for public processing.");
      const key = (await context.status()).snapshots.find(
        (s) => s.key.captureId === outcome.graph.captureId && s.key.tabId === tabId,
      )?.key;
      this.abort.signal.throwIfAborted();
      if (!key) return this.stop("stale", "The captured page is no longer available.");
      this.key = key;
      const observing = await capture.observe({ tabId, pageInstanceId, enabled: true });
      this.observing = observing.active;
      if (this.abort.signal.aborted) this.disconnect();
      this.abort.signal.throwIfAborted();
      if (!observing.active)
        return this.stop("failed", "Could not verify page changes. Try Original.");
      // P14F: an automatic start asks for what suits the captured page's structure.
      if (this.request.automatic)
        objective = automaticObjective(
          outcome.graph.source.title,
          outcome.graph.source.url,
          outcome.graph.pageType,
        );
      const { pack } = await context.inspect({ sources: [key], objective });
      this.abort.signal.throwIfAborted();
      if (!pack.records.length)
        return this.stop("failed", "No matching content was captured. Try words from the page.");
      this.pack = pack;
      // Auto Morph shows its progress only once the page proved eligible and relevant.
      if (this.automatic) this.ports.onEligible?.(this.request.tabId);
      // P14F: registered source images start downloading now, while analysis and generation run,
      // through the same bounded, policy-checked resolver the renderer later reads from.
      for (const asset of mediaRegistry(pack.records).slice(0, 8))
        void this.ports.media?.resolve(key.snapshotId, asset);
      const { summaries, local } = await gatherCollections(context, pack, this.abort.signal);
      this.collections = local;
      // Every record must still resolve. The checks run one at a time: the persistence worker is
      // serial and its request queue is bounded, so a large pack must never flood it (P14F).
      for (const record of [...pack.records, ...local.flatMap((c) => c.records)]) {
        if (!(await context.resolves(record.reference)))
          return this.stop("stale", "A source is no longer available.");
        this.abort.signal.throwIfAborted();
      }
      await this.verify();
      if (api.state.state !== "ready")
        return this.stop(
          "failed",
          "Morph can't reach its local service right now. Browsing still works.",
        );
      if (api.state.health.gatewayCredential !== "configured")
        return this.stop(
          "failed",
          "Morph isn't set up in this build, so it can't build interfaces. Continue in Original.",
        );
      const settings = this.settings();
      await api.generate(
        { generationId, consent: true, pack, collections: summaries },
        this.abort.signal,
        async (frame) => {
          this.abort.signal.throwIfAborted();
          if (!this.key || (!context.valid(this.key) && !(await this.rebase())))
            return this.stop("stale", "The captured page changed. Refresh to continue.");
          this.abort.signal.throwIfAborted();
          switch (frame.state) {
            case "failed":
            case "cancelled":
              this.stop(frame.state, frame.error.message, frame.diagnostics);
              break;
            case "analyzing":
              this.send("analyzing", "Analyzing the page…");
              break;
            case "review":
              await this.verify();
              this.intent = frame.plan.intent;
              this.send("generating", "Composing the interface…", {
                intent: frame.plan.intent,
                pack: this.pack ?? pack,
                collections: this.collections,
              });
              break;
            case "repair":
              await this.verify();
              this.send(
                this.state === "analyzing" ? "analyzing" : "generating",
                "Checking a revised response…",
              );
              break;
            case "streaming":
              this.send("streaming", "Building the interface…", { program: frame.program });
              break;
            case "completed":
              await this.verify();
              if (
                !settings ||
                this.settings() !== settings ||
                api.state.state !== "ready" ||
                frame.metrics.model !== api.state.health.models.generation ||
                frame.metrics.analysis.model !== api.state.health.models.analysis
              )
                return this.stop("stale", "The model configuration changed. Refresh this page.");
              {
                const identity = this.identity();
                if (!identity)
                  return this.stop("stale", "The model configuration changed. Refresh this page.");
                this.cache = { identity, program: frame.program };
              }
              // The refinement passed validation: it replaces the previous result now.
              this.previous?.retire(this.key);
              delete this.previous;
              this.send("completed", "", {
                program: frame.program,
                metrics: frame.metrics,
                diagnostics: frame.diagnostics,
                ...(frame.benchmark && this.pack && this.key
                  ? {
                      benchmark: checkedBenchmark(frame.benchmark, this.pack, this.key, summaries),
                    }
                  : {}),
              });
              break;
          }
        },
      );
    } catch (error) {
      if (!this.abort.signal.aborted)
        this.stop(
          "failed",
          error instanceof MorphError
            ? error.message
            : "Morph unavailable. Check the connection or return to Original.",
        );
    } finally {
      clearTimeout(timer);
    }
  }
}

export class MorphCoordinator {
  private readonly jobs = new Map<string, Job>();
  constructor(private ports: Ports) {}
  private job(request: Start, automatic = false) {
    const job = new Job(request, this.ports, automatic);
    job.onRestore = (previous, state, message) => this.restore(job, previous, state, message);
    return job;
  }
  /** P14G: shows the kept result again after its refinement was cancelled or failed. */
  private restore(
    candidate: Job,
    previous: Job,
    state: "cancelled" | "stale" | "failed",
    message: string,
  ) {
    const id = previous.request.tabId;
    const page = this.ports.browser.capturePage(id);
    // Replaced by another request, or the document is gone: the kept result cannot return.
    if (this.jobs.get(id) !== candidate) return;
    if (
      !page?.contents ||
      page.pageInstanceId !== previous.request.pageInstanceId ||
      page.navigationEpoch !== previous.request.navigationEpoch
    ) {
      this.jobs.delete(id);
      previous.stop("stale", "Source navigated or closed.");
      return;
    }
    this.jobs.set(id, previous);
    const note =
      state === "cancelled"
        ? "Refinement stopped. Your previous result is unchanged."
        : state === "failed"
          ? `The refinement could not be completed. Your previous result is unchanged. ${message}`.trim()
          : "The page changed during the refinement.";
    if (state === "stale")
      previous.stop(
        "stale",
        "The page changed while refining. Refresh to use the latest evidence.",
      );
    else void previous.restore(note);
  }
  /**
   * The page observer stopped. Navigation, a closed tab, a crash or an ineligible page end the
   * result. A transient stop of the same document (the observer script errored or was reset)
   * does not by itself prove anything changed (P14G): observation is re-established, the page is
   * captured again locally, and the result survives only if its evidence is unchanged.
   */
  observationEnded(tabId: string, reason?: string | null) {
    const job = this.jobs.get(tabId);
    if (!job?.observing) return;
    job.observing = false;
    const page = this.ports.browser.capturePage(tabId);
    const transient =
      (reason === "error" || reason === "disabled") &&
      job.state === "completed" &&
      page?.contents &&
      page.pageInstanceId === job.request.pageInstanceId &&
      page.navigationEpoch === job.request.navigationEpoch;
    if (!transient) {
      job.stop("stale", "Page observation stopped. Refresh to verify the source.");
      return;
    }
    void job.reobserve().then((ok) => {
      if (!ok && this.jobs.get(tabId) === job)
        job.stop("stale", "Page observation stopped. Refresh to verify the source.");
    });
  }
  prune() {
    const { browser, context } = this.ports;
    for (const [id, job] of this.jobs) {
      const page = browser.capturePage(id);
      if (
        !page?.contents ||
        page.pageInstanceId !== job.request.pageInstanceId ||
        page.navigationEpoch !== job.request.navigationEpoch
      ) {
        job.stop("stale", "Source navigated or closed.");
        this.jobs.delete(id);
      } else if (job.state === "loading") {
        if (id !== browser.activeTabId || !browser.isMorph(id))
          job.stop("cancelled", "Stopped loading the source.");
      } else if (job.automatic && job.running && id !== browser.activeTabId) {
        // Auto Morph never keeps generating for a tab the user left.
        job.stop("cancelled", "Auto Morph stopped because you switched tabs.");
      } else if (
        job.cache &&
        this.ports.api.state.state === "ready" &&
        job.cache.identity !== job.identity()
      ) {
        job.stop("stale", "The interface configuration changed. Refresh to continue.");
      } else if (job.key && !context.valid(job.key)) {
        // P14G: page activity that leaves the used evidence unchanged keeps the result.
        const key = job.key;
        if (!job.successor()) {
          job.stop("stale", "The source changed. Refresh to use the latest evidence.");
          continue;
        }
        void job.rebase().then((carried) => {
          if (!carried && job.key === key && !context.valid(key) && this.jobs.get(id) === job)
            job.stop("stale", "The source changed. Refresh to use the latest evidence.");
        });
      }
    }
  }
  /**
   * Auto Morph entry (AD-47). Shows an existing valid result without any request. Otherwise it
   * starts one automatic job for the active document unless one is already running.
   */
  automatic(tabId: string, objective: string): "reused" | "started" | "busy" | "denied" {
    const { browser } = this.ports;
    const page = browser.capturePage(tabId);
    if (browser.activeTabId !== tabId || !page?.contents || page.lifecycle !== "ready")
      return "denied";
    const job = this.jobs.get(tabId);
    const same =
      job?.request.pageInstanceId === page.pageInstanceId &&
      job.request.navigationEpoch === page.navigationEpoch;
    if (same && job.reusable) {
      browser.setMorph(tabId, true);
      return "reused";
    }
    if (same && (job.running || job.state === "loading")) return "busy";
    if (urlEligibility(page.url, { allowLoopback: false }).length) return "denied";
    job?.stop("cancelled", "Replaced by Auto Morph.", undefined, false);
    job?.previous?.retire();
    const next = this.job(
      {
        type: "start",
        tabId,
        pageInstanceId: page.pageInstanceId,
        navigationEpoch: page.navigationEpoch,
        generationId: randomUUID(),
        objective,
        consent: true,
      },
      true,
    );
    this.jobs.set(tabId, next);
    void next.run();
    return "started";
  }
  /** Stops generations in flight; completed results stay until their source changes. */
  interrupt(message: string) {
    for (const job of this.jobs.values())
      if (["capturing", "analyzing", "generating", "streaming"].includes(job.state))
        job.stop("cancelled", message);
  }
  close() {
    for (const job of this.jobs.values()) job.stop("cancelled", "Window closed.");
    this.jobs.clear();
  }
  /**
   * One registered image of the requesting generation's pinned snapshot (P14D). The request names
   * an asset id only. The job, document identity, live pin and the image's own evidence must all
   * still be current; anything else is reported as stale or unregistered, never substituted.
   */
  async media(request: MediaRequest): Promise<MediaResult> {
    const { browser, context } = this.ports;
    const unavailable = (reason: "stale" | "unregistered"): MediaResult => ({
      status: "unavailable",
      asset: request.asset,
      reason,
    });
    const job = this.jobs.get(request.tabId);
    const page = browser.capturePage(request.tabId);
    if (
      !job ||
      !job.key ||
      !job.pack ||
      job.request.generationId !== request.generationId ||
      job.request.pageInstanceId !== request.pageInstanceId ||
      job.request.navigationEpoch !== request.navigationEpoch ||
      page?.pageInstanceId !== request.pageInstanceId ||
      page.navigationEpoch !== request.navigationEpoch ||
      !["generating", "streaming", "completed", "loading"].includes(job.state) ||
      !context.valid(job.key)
    )
      return unavailable("stale");
    const key = job.key;
    const asset = mediaRegistry(job.pack.records).find((a) => a.id === request.asset);
    const record = asset && job.pack.records[asset.index];
    if (!asset || !record || !this.ports.media) return unavailable("unregistered");
    if (!(await context.resolves(record.reference)) || !context.valid(key))
      return unavailable("stale");
    return this.ports.media.resolve(key.snapshotId, asset);
  }
  async command(cmd: MorphCommand) {
    const { browser, capture, context } = this.ports;
    const id = cmd.tabId;
    const page = browser.capturePage(id);
    if (
      browser.activeTabId !== id ||
      !page?.contents ||
      page.pageInstanceId !== cmd.pageInstanceId ||
      page.navigationEpoch !== cmd.navigationEpoch
    )
      deny("The active source changed.");
    if (cmd.type === "view") {
      browser.setMorph(id, cmd.mode === "morph");
      const current = this.jobs.get(id);
      // Returning to Original stops an automatic request that has not finished.
      if (cmd.mode === "original" && current?.automatic && current.running)
        current.stop("cancelled", "Auto Morph stopped. Morph this page whenever you want.");
      this.prune();
      return;
    }
    if (!browser.isMorph(id)) deny("Open Morph first.");
    const job = this.jobs.get(id);
    if (cmd.type === "start") {
      if (urlEligibility(page.url, { allowLoopback: false }).length)
        deny("Only eligible public HTTPS pages can be processed.");
      if (job?.request.generationId === cmd.generationId) deny("Generation already started.");
      const next = this.job(cmd);
      // The same objective on an unchanged page reuses the validated result (AD-47).
      if (
        job?.reusable &&
        job.request.objective === cmd.objective &&
        job.request.pageInstanceId === cmd.pageInstanceId &&
        job.request.navigationEpoch === cmd.navigationEpoch
      ) {
        this.jobs.set(id, next);
        if (next.reuse(job)) return;
      }
      // P14G: a refinement is a candidate. A completed result is kept, not cancelled, until the
      // candidate completes; a candidate replaced by another passes the kept result along.
      const kept =
        job &&
        !job.abort.signal.aborted &&
        job.state === "completed" &&
        job.cache &&
        job.request.pageInstanceId === cmd.pageInstanceId &&
        job.request.navigationEpoch === cmd.navigationEpoch
          ? job
          : job?.previous;
      if (job && job !== kept)
        job.stop("cancelled", "Replaced by a new request.", undefined, false);
      if (kept) {
        // The candidate installs its own observer; the kept result takes it back if restored.
        kept.observing = false;
        next.previous = kept;
      }
      this.jobs.set(id, next);
      void next.run();
      return;
    }
    if (!job || job.request.generationId !== cmd.generationId) deny("This request expired.");
    if (cmd.type === "cancel") {
      job.stop("cancelled", "Morph cancelled.");
      return;
    }
    const { pack, key } = job;
    if (
      !key ||
      !pack ||
      !job.cache ||
      job.state !== "completed" ||
      key.captureRevision !== cmd.captureRevision ||
      !context.valid(key) ||
      job.events.has(cmd.eventId)
    )
      deny("Refresh this snapshot first.");
    job.events.add(cmd.eventId);
    const current = () =>
      this.jobs.get(id) === job &&
      browser.activeTabId === id &&
      browser.isMorph(id) &&
      job.state === "completed" &&
      context.valid(key);
    await job.verify();
    if (!current()) deny("The active source changed.");
    if (cmd.type === "open") {
      let item: ReturnType<typeof resolveItem>;
      let url: string;
      try {
        item = resolveItem(pack.records, cmd.alias, job.collections);
        url = destination(pack, cmd.alias, cmd.destination, job.collections);
      } catch {
        return deny("Source unavailable.");
      }
      if (
        urlEligibility(url, { allowLoopback: false }).length ||
        !(await context.resolves(item.record.reference)) ||
        !current()
      )
        deny("Source unavailable.");
      await browser.execute({ type: "tab.create", input: url, activate: true });
      return;
    }
    job.send("loading", "Looking for more records…");
    try {
      const result = await capture.loadMore({ tabId: id, pageInstanceId: cmd.pageInstanceId });
      if (job.abort.signal.aborted) return;
      const summary = `${result.newRecords} new records · ${result.stopReason.replaceAll("-", " ")}.`;
      if (!context.valid(key) || result.newRecords || result.updatedRecords)
        job.stop("stale", `${summary} Refresh to include changes.`);
      else job.send("completed", `${summary} Continue in Original if the page needs attention.`);
    } catch {
      job.stop("stale", "Loading stopped. Check Original before refreshing.");
    }
  }
}
