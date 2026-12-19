import {
  CAPTURE_BUDGET_MS,
  type CaptureOutcome,
  type CaptureRequest,
  type CaptureUpdateEvent,
  captureRequestSchema,
  type GraphChanges,
  type IneligibleReason,
  type LoadMoreOutcome,
  type LoadMoreRequest,
  type LoadMoreStatus,
  type LoadMoreStopReason,
  loadMoreLimits,
  loadMoreOutcomeSchema,
  loadMoreRequestSchema,
  MorphError,
  type MorphErrorCode,
  type MorphErrorPayload,
  type MutationBatchSummary,
  type ObservationState,
  type ObservationStopReason,
  type ObserveRequest,
  observationLimits,
  observeRequestSchema,
  type PageGraph,
  pageGraphSchema,
  type RawCapture,
  type RawMutationBatch,
  type RawScrollStepResult,
  type RawTargetedCapture,
  rawCaptureSchema,
  rawMutationBatchSchema,
  rawScrollStepResultSchema,
  rawTargetedCaptureSchema,
  reconciliationLimits,
  type TabId,
  type TabLifecycle,
} from "@morph/contracts";
import {
  buildPageGraphWithMeta,
  createLedger,
  type ReconciliationLedger,
  reconcileGraphs,
  reconcileTargetedCapture,
} from "@morph/page-graph";
import {
  documentEligibility,
  type EligibilityOptions,
  mergeReasons,
  type NetworkFacts,
  networkEligibility,
  urlEligibility,
} from "./eligibility.js";
import {
  captureScript,
  observerDisconnectScript,
  observerInstallScript,
  observerWaitScript,
  scrollStepScript,
  targetedCaptureScript,
} from "./script.js";

/** The document a tab shows now, as the browser model knows it. */
export interface CaptureTarget {
  tabId: TabId;
  pageInstanceId: number;
  navigationEpoch: number;
  url: string;
  lifecycle: TabLifecycle;
}

/** A tab's current document as the browser model reports it, for cancelling captures. */
export type LiveDocument = Pick<
  CaptureTarget,
  "tabId" | "pageInstanceId" | "navigationEpoch" | "lifecycle"
>;

interface InFlight {
  revision: number;
  target: CaptureTarget;
  /** Why the capture was stopped, once it was. */
  reason: MorphError | null;
  abort(reason: MorphError): void;
}

interface RetainedEntry {
  graph: PageGraph;
  ledger: ReconciliationLedger;
}

interface ObservationSession {
  tabId: TabId;
  pageInstanceId: number;
  navigationEpoch: number;
  url: string;
  token: string;
  active: boolean;
  batchesProcessed: number;
  targetedCaptures: number;
  fullFallbackCaptures: number;
  ignoredMutations: number;
  observedShadowRoots: number;
  stopReason: ObservationStopReason | null;
  stop(reason: ObservationStopReason, disconnectPage?: boolean): void;
}

interface LoadMoreSession {
  tabId: TabId;
  pageInstanceId: number;
  navigationEpoch: number;
  stopReason: LoadMoreStopReason | null;
  cancellationNote: string | null;
  inPageScriptRunning: boolean;
  abort(reason: LoadMoreStopReason, note?: string): void;
}

/** What the capture service needs from the browser host. Electron implements it in main. */
export interface CapturePorts {
  target(tabId: TabId): CaptureTarget | null;
  network(tabId: TabId, url: string): NetworkFacts | null;
  /** Runs a fixed application-owned script in the tab's isolated world and returns its result. */
  run(tabId: TabId, script: string): Promise<unknown>;
  /** Monotonic milliseconds. */
  now(): number;
  /** Wall clock, for capture timestamps. */
  clock(): Date;
  /** 32 lowercase hex characters from a secure source. */
  randomId(): string;
}

export interface CaptureServiceOptions extends EligibilityOptions {
  budgetMs?: number;
  /** Graphs kept in memory, one per tab, least recently captured evicted first. */
  retainedGraphs?: number;
  /** Debounce override for mutation observation (bounded to approved limits). */
  observeDebounceMs?: number;
  /** Max-wait override for mutation observation (bounded to approved limits). */
  observeMaxWaitMs?: number;
  /** Optional listener notified on mutation captures, observer state changes, and load-more results. */
  onUpdate?: (event: CaptureUpdateEvent) => void;
  /** Application-owned consumers receive only committed graphs and invalidations. */
  onRetained?: (graph: PageGraph) => void;
  onForgotten?: (tabId: TabId) => void;
}

/** Time kept for validation, reconciliation and the response after the graph is built. */
const VALIDATION_RESERVE_MS = 60;

/** Explicit explanation when an active isolated-world script cannot be physically interrupted. */
const LOGICAL_CANCEL_NOTE =
  "Operation cancelled logically; an isolated-world script already running in the page cannot be physically interrupted and its late result is discarded.";

const fail = (code: MorphErrorCode, message: string, retryable = true): MorphError =>
  new MorphError({ code, message, source: "desktop", retryable });

const withoutFragment = (value: string) => {
  const hash = value.indexOf("#");
  return hash === -1 ? value : value.slice(0, hash);
};

const collectUniqueRecordIds = (graph: PageGraph): Set<string> => {
  const ids = new Set<string>();
  let hasStructured = false;
  for (const block of graph.blocks) {
    if (block.kind === "dataset") {
      hasStructured = true;
      for (const r of block.records) ids.add(r.logicalId);
    } else if (block.kind === "table") {
      hasStructured = true;
      for (const row of block.rows) if (!row.header) ids.add(row.logicalId);
    }
  }
  if (!hasStructured) {
    for (const block of graph.blocks) ids.add(block.logicalId);
  }
  return ids;
};

const countUniqueRecords = (graph: PageGraph): { total: number; previouslyObserved: number } => {
  let total = 0;
  let previouslyObserved = 0;
  let hasStructured = false;
  for (const block of graph.blocks) {
    if (block.kind === "dataset") {
      hasStructured = true;
      total += block.records.length;
      previouslyObserved += block.records.filter(
        (r) => r.presence === "previously-observed",
      ).length;
    } else if (block.kind === "table") {
      hasStructured = true;
      total += block.rows.filter((r) => !r.header).length;
    }
  }
  if (!hasStructured) total = graph.blocks.length;
  return { total, previouslyObserved };
};

/**
 * Captures and incrementally synchronizes a tab's rendered page into a validated Semantic Page
 * Graph within approved budgets (AD-42, Phase 6).
 *
 * Responsibilities:
 *  - On-demand full capture (`capture`) with eligibility, staleness, 500 ms budget, validation,
 *    logical identity continuity, versioned evidence lineage and bounded memory retention.
 *  - Explicitly authorized isolated-world DOM mutation observation (`observe`) with burst
 *    coalescing, decorative-mutation filtering, targeted recapture and full-recapture fallback.
 *  - User-initiated bounded infinite-scroll loading (`loadMore`) enforcing max 3 attempts,
 *    max 10 s duration, max 100 new records and max 500 ms per capture, with early stopping and
 *    clear separation between logical cancellation and physical script interruption.
 */
export class CaptureService {
  readonly #ports: CapturePorts;
  readonly #budgetMs: number;
  readonly #retainedGraphs: number;
  readonly #allowLoopback: boolean;
  readonly #observeDebounceMs: number;
  readonly #observeMaxWaitMs: number;
  readonly #onUpdate: ((event: CaptureUpdateEvent) => void) | undefined;

  readonly #onRetained: CaptureServiceOptions["onRetained"];
  readonly #onForgotten: CaptureServiceOptions["onForgotten"];
  readonly #revisions = new Map<TabId, number>();
  readonly #retained = new Map<TabId, RetainedEntry>();
  readonly #inFlight = new Map<TabId, InFlight>();
  readonly #observers = new Map<TabId, ObservationSession>();
  readonly #loaders = new Map<TabId, LoadMoreSession>();

  constructor(ports: CapturePorts, options: CaptureServiceOptions) {
    this.#ports = ports;
    this.#budgetMs = options.budgetMs ?? CAPTURE_BUDGET_MS;
    this.#retainedGraphs = options.retainedGraphs ?? reconciliationLimits.maxRetainedGraphs;
    this.#allowLoopback = options.allowLoopback;
    this.#observeDebounceMs = options.observeDebounceMs ?? observationLimits.debounceMs;
    this.#observeMaxWaitMs = options.observeMaxWaitMs ?? observationLimits.maxWaitMs;
    this.#onUpdate = options.onUpdate;
    this.#onRetained = options.onRetained;
    this.#onForgotten = options.onForgotten;
  }

  /** The latest graph captured for a tab's current page instance, if any. */
  latest(tabId: TabId, pageInstanceId: number): PageGraph | null {
    const entry = this.#retained.get(tabId);
    return entry && entry.graph.source.pageInstanceId === pageInstanceId ? entry.graph : null;
  }

  /** Current observation status for a tab, if observing. */
  observation(tabId: TabId): ObservationState | null {
    const obs = this.#observers.get(tabId);
    return obs ? this.#toObservationState(obs) : null;
  }

  /** Diagnostics for memory & resource verification tests. */
  stats(): {
    retainedGraphs: number;
    activeObservers: number;
    inFlightCaptures: number;
    activeLoaders: number;
  } {
    return {
      retainedGraphs: this.#retained.size,
      activeObservers: this.#observers.size,
      inFlightCaptures: this.#inFlight.size,
      activeLoaders: this.#loaders.size,
    };
  }

  /** Drops what is held for a tab: on close, ineligibility, and when its document changes. */
  forget(tabId: TabId): void {
    if (this.#retained.delete(tabId)) this.#onForgotten?.(tabId);
  }

  /** Releases a tab entirely when it closes, ending all in-flight capture, loading and observation. */
  release(tabId: TabId): void {
    this.#stopObserver(tabId, "tab-closed", false);
    this.#abortLoader(tabId, "tab-closed");
    this.#abortCapture(tabId, fail("capture.cancelled", "The tab closed during capture.", false));
    this.forget(tabId);
    this.#revisions.delete(tabId);
  }

  /** Releases all tabs and resources (for window close / app shutdown). */
  dispose(): void {
    for (const tabId of new Set([
      ...this.#observers.keys(),
      ...this.#loaders.keys(),
      ...this.#inFlight.keys(),
      ...this.#retained.keys(),
      ...this.#revisions.keys(),
    ])) {
      this.release(tabId);
    }
  }

  /**
   * Logically cancels any in-flight capture or infinite-scroll loading operation on `tabId`.
   * Returns whether an active operation was cancelled.
   */
  cancel(tabId: TabId): boolean {
    const cancelledLoader = this.#abortLoader(tabId, "user-cancelled");
    const cancelledCapture = this.#abortCapture(
      tabId,
      fail("capture.cancelled", "The capture was cancelled.", false),
    );
    return cancelledLoader || cancelledCapture;
  }

  /**
   * Follows the browser model's live documents. Closed tabs are released; crashed renderers or
   * changed documents (cross-document navigation or SPA route epoch change) end in-flight
   * captures, bounded loading and active observers, and drop stale graphs/ledgers.
   */
  prune(documents: Iterable<LiveDocument>): void {
    const live = new Map<TabId, LiveDocument>();
    for (const document of documents) live.set(document.tabId, document);

    const trackedTabs = new Set<TabId>([
      ...this.#revisions.keys(),
      ...this.#inFlight.keys(),
      ...this.#observers.keys(),
      ...this.#loaders.keys(),
      ...this.#retained.keys(),
    ]);
    for (const tabId of trackedTabs) {
      if (!live.has(tabId)) this.release(tabId);
    }

    for (const [tabId, flight] of [...this.#inFlight]) {
      const now = live.get(tabId);
      if (!now) continue;
      if (now.lifecycle === "crashed") {
        this.#abortCapture(
          tabId,
          fail("capture.failed", "The page stopped responding during capture."),
        );
      } else if (
        now.pageInstanceId !== flight.target.pageInstanceId ||
        now.navigationEpoch !== flight.target.navigationEpoch
      ) {
        this.#abortCapture(
          tabId,
          fail("capture.stale", "The page changed while it was being read."),
        );
      }
    }

    for (const [tabId, loader] of [...this.#loaders]) {
      const now = live.get(tabId);
      if (!now) continue;
      if (now.lifecycle === "crashed") {
        this.#abortLoader(tabId, "renderer-crashed");
      } else if (
        now.pageInstanceId !== loader.pageInstanceId ||
        now.navigationEpoch !== loader.navigationEpoch
      ) {
        this.#abortLoader(tabId, "navigated");
      } else if (now.lifecycle === "unloaded" || now.lifecycle === "failed") {
        this.#abortLoader(tabId, "tab-invalid");
      }
    }

    for (const [tabId, obs] of [...this.#observers]) {
      const now = live.get(tabId);
      if (!now) continue;
      if (now.lifecycle === "crashed") {
        this.#stopObserver(tabId, "renderer-crashed", false);
      } else if (now.pageInstanceId !== obs.pageInstanceId) {
        // Cross-document navigation destroyed the prior isolated world; just release host state.
        this.#stopObserver(tabId, "navigated", false);
      } else if (now.navigationEpoch !== obs.navigationEpoch) {
        // SPA route change kept the same document world alive; disconnect the observer explicitly.
        this.#stopObserver(tabId, "navigated", true);
      }
    }

    for (const [tabId, entry] of [...this.#retained]) {
      const now = live.get(tabId);
      if (
        !now ||
        now.lifecycle === "crashed" ||
        now.lifecycle === "unloaded" ||
        now.lifecycle === "failed" ||
        now.pageInstanceId !== entry.graph.source.pageInstanceId ||
        now.navigationEpoch !== entry.graph.source.navigationEpoch
      ) {
        this.forget(tabId);
      }
    }
  }

  // =========================================================================
  // 1. Full capture (manual or reconciled)
  // =========================================================================

  async capture(input: CaptureRequest): Promise<CaptureOutcome> {
    const request = captureRequestSchema.parse(input);
    return this.#captureInternal(request, { captureMode: "full", endOfContent: false });
  }

  async #captureInternal(
    request: CaptureRequest,
    opts: {
      captureMode: "full" | "full-fallback";
      endOfContent: boolean;
      observer?: ObservationSession;
    },
  ): Promise<CaptureOutcome> {
    const ports = this.#ports;
    const budget = this.#budgetMs;
    const started = ports.now();
    const deadline = started + budget;

    const target = ports.target(request.tabId);
    if (!target) throw fail("browser.unknown_tab", "The tab no longer exists.", false);
    if (target.pageInstanceId !== request.pageInstanceId)
      throw fail("capture.stale", "The tab shows a different page than the one requested.");
    if (target.lifecycle !== "ready")
      throw fail("capture.not_ready", "The page has not finished loading.");

    const network = ports.network(request.tabId, target.url);
    const early = mergeReasons(
      urlEligibility(target.url, this.#eligibilityOptions()),
      networkEligibility(network, target.url, this.#eligibilityOptions()),
    );
    if (early.length > 0) return this.#ineligible(request, early);

    const revision = (this.#revisions.get(request.tabId) ?? 0) + 1;
    this.#revisions.set(request.tabId, revision);
    // A newer capture of the same tab supersedes the one in flight.
    this.#abortCapture(
      request.tabId,
      fail("capture.stale", "A newer capture of this tab superseded this one."),
    );
    let stop!: (reason: MorphError) => void;
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = reject;
    });
    stopped.catch(() => {});
    const flight: InFlight = {
      revision,
      target,
      reason: null,
      abort: (reason) => {
        flight.reason ??= reason;
        stop(reason);
      },
    };
    this.#inFlight.set(request.tabId, flight);
    try {
      return await this.#runFullCapture(
        request,
        target,
        network,
        revision,
        flight,
        stopped,
        started,
        deadline,
        opts,
      );
    } finally {
      if (this.#inFlight.get(request.tabId) === flight) this.#inFlight.delete(request.tabId);
    }
  }

  async #runFullCapture(
    request: CaptureRequest,
    target: CaptureTarget,
    network: NetworkFacts | null,
    revision: number,
    flight: InFlight,
    stopped: Promise<never>,
    started: number,
    deadline: number,
    opts: {
      captureMode: "full" | "full-fallback";
      endOfContent: boolean;
      observer?: ObservationSession;
    },
  ): Promise<CaptureOutcome> {
    const ports = this.#ports;
    const budget = this.#budgetMs;
    let result: unknown;
    const runStarted = ports.now();
    try {
      result = await this.#withDeadline(
        Promise.race([ports.run(request.tabId, captureScript()), stopped]),
        deadline - VALIDATION_RESERVE_MS,
      );
    } catch (error) {
      if (flight.reason) throw flight.reason;
      if (error instanceof MorphError) throw error;
      this.#assertCurrent(request, target, revision);
      throw fail("capture.failed", "The page could not be read.", true);
    }
    if (flight.reason) throw flight.reason;
    const scriptMs = ports.now() - runStarted;
    const capturedAt = ports.clock().toISOString();
    this.#assertCurrent(request, target, revision);

    if (
      opts.observer &&
      (!opts.observer.active || this.#observers.get(request.tabId) !== opts.observer)
    )
      throw fail("capture.stale", "Observation ended during capture.");
    const raw = this.#parseRaw(result);
    if (withoutFragment(raw.url) !== withoutFragment(target.url))
      throw fail("capture.stale", "The page changed while it was being read.");
    const late = documentEligibility(raw.signals, raw.contentType);
    if (late.length > 0) return this.#ineligible(request, late);
    if (raw.withheld)
      throw fail("capture.invalid_result", "The capture withheld content without a reason.", false);

    const buildStarted = ports.now();
    const built = buildPageGraphWithMeta(raw, {
      captureId: `cap_${ports.randomId()}`,
      source: {
        tabId: request.tabId,
        pageInstanceId: target.pageInstanceId,
        navigationEpoch: target.navigationEpoch,
        captureRevision: revision,
        capturedAt,
        httpStatus: network?.status ?? null,
      },
      deadline: deadline - VALIDATION_RESERVE_MS,
      now: () => ports.now(),
    });

    const previousEntry = this.#matchingRetained(
      request.tabId,
      target.pageInstanceId,
      target.navigationEpoch,
    );
    let finalBody = built.graph;
    let changes: GraphChanges | null = null;
    let nextLedger: ReconciliationLedger;
    if (previousEntry) {
      const reconciled = reconcileGraphs(previousEntry.graph, built.graph, {
        ledger: previousEntry.ledger,
        nextMeta: built.meta,
        captureMode: opts.captureMode,
        endOfContent: opts.endOfContent,
      });
      finalBody = reconciled.graph;
      changes = reconciled.changes;
      nextLedger = reconciled.ledger;
    } else {
      nextLedger = createLedger(built.graph, built.meta);
    }
    const buildMs = ports.now() - buildStarted;

    const parsed = pageGraphSchema.safeParse({
      ...finalBody,
      timings: {
        budgetMs: budget,
        extractMs: raw.timing.extractMs,
        scriptMs,
        buildMs,
        totalMs: ports.now() - started,
      },
    });
    if (!parsed.success)
      throw fail("capture.invalid_result", "The page graph failed validation.", false);
    const graph = parsed.data;
    graph.timings.totalMs = ports.now() - started;
    if (graph.timings.totalMs > budget)
      throw fail(
        "capture.timeout",
        `Capture took ${Math.round(graph.timings.totalMs)} ms, over the ${budget} ms budget.`,
      );
    this.#assertCurrent(request, target, revision);

    this.#retain(request.tabId, { graph, ledger: nextLedger });
    return { status: "captured", graph, changes };
  }

  // =========================================================================
  // 2. Dynamic DOM observation (isolated-world MutationObserver)
  // =========================================================================

  /**
   * Explicitly authorizes or stops isolated-world DOM observation on one specific page instance.
   * Only authorized, eligible pages are observed; irrelevant visual mutations are ignored in-page.
   */
  async observe(input: ObserveRequest): Promise<ObservationState> {
    const request = observeRequestSchema.parse(input);
    const ports = this.#ports;

    if (!request.enabled) {
      const existing = this.#observers.get(request.tabId);
      if (existing) {
        this.#stopObserver(request.tabId, "disabled", true);
        return this.#toObservationState(existing);
      }
      const target = ports.target(request.tabId);
      return {
        tabId: request.tabId,
        pageInstanceId: target?.pageInstanceId ?? request.pageInstanceId,
        navigationEpoch: target?.navigationEpoch ?? 0,
        active: false,
        batchesProcessed: 0,
        targetedCaptures: 0,
        fullFallbackCaptures: 0,
        ignoredMutations: 0,
        observedShadowRoots: 0,
        stopReason: "disabled",
      };
    }

    const target = ports.target(request.tabId);
    if (!target) throw fail("browser.unknown_tab", "The tab no longer exists.", false);
    if (target.pageInstanceId !== request.pageInstanceId)
      throw fail("capture.stale", "The tab shows a different page than the one requested.");
    if (target.lifecycle !== "ready")
      throw fail("capture.not_ready", "The page has not finished loading.");

    // Verify URL + network + document eligibility before installing any observer.
    const network = ports.network(request.tabId, target.url);
    const early = mergeReasons(
      urlEligibility(target.url, this.#eligibilityOptions()),
      networkEligibility(network, target.url, this.#eligibilityOptions()),
    );
    if (early.length > 0) {
      this.forget(request.tabId);
      this.#stopObserver(request.tabId, "ineligible", true);
      return {
        tabId: request.tabId,
        pageInstanceId: target.pageInstanceId,
        navigationEpoch: target.navigationEpoch,
        active: false,
        batchesProcessed: 0,
        targetedCaptures: 0,
        fullFallbackCaptures: 0,
        ignoredMutations: 0,
        observedShadowRoots: 0,
        stopReason: "ineligible",
      };
    }

    // Ensure baseline graph (and isolated-world target tokens) exist and document is eligible.
    const existingGraph = this.#matchingRetained(
      request.tabId,
      target.pageInstanceId,
      target.navigationEpoch,
    );
    if (!existingGraph) {
      const baseline = await this.capture({
        tabId: request.tabId,
        pageInstanceId: target.pageInstanceId,
      });
      if (baseline.status === "ineligible") {
        return {
          tabId: request.tabId,
          pageInstanceId: target.pageInstanceId,
          navigationEpoch: target.navigationEpoch,
          active: false,
          batchesProcessed: 0,
          targetedCaptures: 0,
          fullFallbackCaptures: 0,
          ignoredMutations: 0,
          observedShadowRoots: 0,
          stopReason: "ineligible",
        };
      }
    }

    // Re-check target after baseline capture.
    const current = ports.target(request.tabId);
    if (
      !current ||
      current.pageInstanceId !== target.pageInstanceId ||
      current.navigationEpoch !== target.navigationEpoch ||
      current.lifecycle !== "ready"
    ) {
      throw fail("capture.stale", "The page changed before observation could start.");
    }

    // Supersede any existing observer on this tab.
    this.#stopObserver(request.tabId, "superseded", true);

    const token = `obs_${ports.randomId().slice(0, 16)}`;
    let observedShadowRoots = 0;
    try {
      const installRaw = await this.#withDeadline(
        ports.run(
          request.tabId,
          observerInstallScript(token, {
            debounceMs: this.#observeDebounceMs,
            maxWaitMs: this.#observeMaxWaitMs,
          }),
        ),
        ports.now() + 500,
      );
      if (typeof installRaw === "string") {
        const parsed = JSON.parse(installRaw) as { observedShadowRoots?: number };
        if (typeof parsed.observedShadowRoots === "number") {
          observedShadowRoots = parsed.observedShadowRoots;
        }
      }
    } catch {
      throw fail("capture.failed", "Could not start observing page changes.", true);
    }

    // Verify page did not navigate while installing.
    const afterInstall = ports.target(request.tabId);
    if (
      !afterInstall ||
      afterInstall.pageInstanceId !== target.pageInstanceId ||
      afterInstall.navigationEpoch !== target.navigationEpoch
    ) {
      ports.run(request.tabId, observerDisconnectScript(token)).catch(() => {});
      throw fail("capture.stale", "The page changed while starting observation.");
    }

    const session: ObservationSession = {
      tabId: request.tabId,
      pageInstanceId: target.pageInstanceId,
      navigationEpoch: target.navigationEpoch,
      url: target.url,
      token,
      active: true,
      batchesProcessed: 0,
      targetedCaptures: 0,
      fullFallbackCaptures: 0,
      ignoredMutations: 0,
      observedShadowRoots,
      stopReason: null,
      stop: (reason, disconnectPage = true) => {
        if (!session.active) return;
        session.active = false;
        session.stopReason = reason;
        if (this.#observers.get(request.tabId) === session) {
          this.#observers.delete(request.tabId);
        }
        if (disconnectPage) {
          ports.run(request.tabId, observerDisconnectScript(token)).catch(() => {});
        }
        this.#emit({ kind: "observation-changed", state: this.#toObservationState(session) });
      },
    };
    this.#observers.set(request.tabId, session);
    const state = this.#toObservationState(session);
    this.#emit({ kind: "observation-changed", state });
    void this.#watchLoop(session);
    return state;
  }

  async #watchLoop(session: ObservationSession): Promise<void> {
    const ports = this.#ports;
    while (session.active) {
      let raw: unknown;
      try {
        raw = await ports.run(session.tabId, observerWaitScript(session.token));
      } catch {
        if (!session.active) return;
        const now = ports.target(session.tabId);
        if (!now) session.stop("tab-closed", false);
        else if (now.lifecycle === "crashed") session.stop("renderer-crashed", false);
        else if (
          now.pageInstanceId !== session.pageInstanceId ||
          now.navigationEpoch !== session.navigationEpoch
        )
          session.stop("navigated", false);
        else session.stop("error", false);
        return;
      }
      if (!session.active) return;
      const batch = this.#parseMutationBatch(raw);
      if (!batch || batch.kind === "stopped" || batch.token !== session.token) {
        if (session.active) session.stop("disabled", false);
        return;
      }

      // Guard against stale page instances or SPA route changes.
      const current = ports.target(session.tabId);
      if (!current) {
        session.stop("tab-closed", false);
        return;
      }
      if (current.lifecycle === "crashed") {
        session.stop("renderer-crashed", false);
        return;
      }
      if (
        current.pageInstanceId !== session.pageInstanceId ||
        current.navigationEpoch !== session.navigationEpoch ||
        withoutFragment(current.url) !== withoutFragment(session.url)
      ) {
        session.stop("navigated", current.pageInstanceId === session.pageInstanceId);
        return;
      }

      session.ignoredMutations += batch.ignoredMutations;
      session.observedShadowRoots = batch.observedShadowRoots;

      // Avoid racing with an active user-initiated loadMore operation on the same tab.
      if (this.#loaders.has(session.tabId)) continue;

      let captureMode: MutationBatchSummary["captureMode"] = "full";
      let fallbackReason = batch.fallbackReason;
      let outcome: CaptureOutcome | null = null;

      try {
        const previousEntry = this.#matchingRetained(
          session.tabId,
          session.pageInstanceId,
          session.navigationEpoch,
        );
        const previousRevision = this.#revisions.get(session.tabId);
        if (batch.targetedEligible && batch.targetTokens.length > 0 && previousEntry) {
          const targeted = await this.#tryTargetedCapture(
            { tabId: session.tabId, pageInstanceId: session.pageInstanceId },
            current,
            batch.targetTokens,
            previousEntry,
            session,
          );
          if (targeted.kind === "outcome") {
            outcome = targeted.outcome;
            captureMode = "targeted";
            session.targetedCaptures += 1;
          } else {
            fallbackReason = targeted.reason;
          }
        }

        if (!outcome) {
          // A rejected script can settle after disable, replacement, navigation or eviction.
          if (!session.active || this.#observers.get(session.tabId) !== session) return;
          const now = ports.target(session.tabId);
          if (
            !now ||
            now.pageInstanceId !== session.pageInstanceId ||
            now.navigationEpoch !== session.navigationEpoch ||
            withoutFragment(now.url) !== withoutFragment(session.url)
          )
            throw fail("capture.stale", "The observed page changed.");
          if (
            this.#revisions.get(session.tabId) !== previousRevision ||
            this.#retained.get(session.tabId) !== (previousEntry ?? undefined) ||
            this.#inFlight.has(session.tabId) ||
            this.#loaders.has(session.tabId)
          )
            continue;
          const mode = batch.targetedEligible || fallbackReason ? "full-fallback" : "full";
          outcome = await this.#captureInternal(
            { tabId: session.tabId, pageInstanceId: session.pageInstanceId },
            { captureMode: mode, endOfContent: false, observer: session },
          );
          captureMode = mode;
          session.fullFallbackCaptures += 1;
        }
      } catch (error) {
        if (!session.active) return;
        if (error instanceof MorphError && error.code === "capture.stale") {
          const now = ports.target(session.tabId);
          if (
            !now ||
            now.pageInstanceId !== session.pageInstanceId ||
            now.navigationEpoch !== session.navigationEpoch
          ) {
            session.stop(
              "navigated",
              Boolean(now && now.pageInstanceId === session.pageInstanceId),
            );
            return;
          }
        }
        continue;
      }

      if (!session.active || !outcome) return;
      session.batchesProcessed += 1;

      const mutationSummary: MutationBatchSummary = {
        seq: batch.seq,
        rawMutations: batch.rawMutations,
        meaningfulMutations: batch.meaningfulMutations,
        ignoredMutations: batch.ignoredMutations,
        categories: batch.categories,
        captureMode,
        targetedRoots: captureMode === "targeted" ? batch.targetTokens.length : 0,
        fallbackReason: captureMode === "targeted" ? null : fallbackReason,
        coalescedMs: batch.coalescedMs,
        observedShadowRoots: batch.observedShadowRoots,
      };

      this.#emit({
        kind: "mutation-captured",
        tabId: session.tabId,
        pageInstanceId: session.pageInstanceId,
        navigationEpoch: session.navigationEpoch,
        outcome,
        mutation: mutationSummary,
      });

      if (outcome.status === "ineligible") {
        session.stop("ineligible", true);
        return;
      }
      this.#emit({ kind: "observation-changed", state: this.#toObservationState(session) });
    }
  }

  async #tryTargetedCapture(
    request: CaptureRequest,
    target: CaptureTarget,
    targetTokens: string[],
    previousEntry: RetainedEntry,
    session: ObservationSession,
  ): Promise<{ kind: "outcome"; outcome: CaptureOutcome } | { kind: "fallback"; reason: string }> {
    const ports = this.#ports;
    const budget = this.#budgetMs;
    const started = ports.now();
    const deadline = started + budget;

    const network = ports.network(request.tabId, target.url);
    const early = mergeReasons(
      urlEligibility(target.url, this.#eligibilityOptions()),
      networkEligibility(network, target.url, this.#eligibilityOptions()),
    );
    if (early.length > 0) {
      return { kind: "outcome", outcome: this.#ineligible(request, early) };
    }

    const revision = (this.#revisions.get(request.tabId) ?? 0) + 1;
    const runStarted = ports.now();
    let result: unknown;
    try {
      result = await this.#withDeadline(
        ports.run(request.tabId, targetedCaptureScript(targetTokens)),
        deadline - VALIDATION_RESERVE_MS,
      );
    } catch {
      return { kind: "fallback", reason: "targeted-script-failed" };
    }
    const scriptMs = ports.now() - runStarted;
    const capturedAt = ports.clock().toISOString();

    // Ensure document did not change while reading.
    const current = ports.target(request.tabId);
    if (
      !current ||
      current.pageInstanceId !== target.pageInstanceId ||
      current.navigationEpoch !== target.navigationEpoch ||
      withoutFragment(current.url) !== withoutFragment(target.url)
    ) {
      throw fail("capture.stale", "The page changed while it was being read.");
    }

    if (
      this.#retained.get(request.tabId) !== previousEntry ||
      (this.#revisions.get(request.tabId) ?? 0) + 1 !== revision ||
      this.#inFlight.has(request.tabId) ||
      !session.active ||
      this.#observers.get(request.tabId) !== session
    )
      throw fail("capture.stale", "A newer capture superseded this update.");
    const rawTargeted = this.#parseTargeted(result);
    if (!rawTargeted) return { kind: "fallback", reason: "invalid-targeted-payload" };
    if (withoutFragment(rawTargeted.url) !== withoutFragment(target.url)) {
      throw fail("capture.stale", "The page changed while it was being read.");
    }
    const late = documentEligibility(rawTargeted.signals, rawTargeted.contentType);
    if (late.length > 0) {
      return { kind: "outcome", outcome: this.#ineligible(request, late) };
    }
    if (rawTargeted.withheld) {
      return { kind: "fallback", reason: "unexpected-withheld" };
    }

    const buildStarted = ports.now();
    const patched = reconcileTargetedCapture(previousEntry.graph, rawTargeted, {
      captureId: `cap_${ports.randomId()}`,
      source: {
        tabId: request.tabId,
        pageInstanceId: target.pageInstanceId,
        navigationEpoch: target.navigationEpoch,
        captureRevision: revision,
        capturedAt,
        httpStatus: network?.status ?? null,
      },
      ledger: previousEntry.ledger,
      deadline: deadline - VALIDATION_RESERVE_MS,
      now: () => ports.now(),
    });
    if (patched.fallbackRequired) {
      return { kind: "fallback", reason: patched.reason };
    }
    const buildMs = ports.now() - buildStarted;

    const parsed = pageGraphSchema.safeParse({
      ...patched.graph,
      timings: {
        budgetMs: budget,
        extractMs: rawTargeted.timing.extractMs,
        scriptMs,
        buildMs,
        totalMs: ports.now() - started,
      },
    });
    if (!parsed.success) return { kind: "fallback", reason: "targeted-validation-failed" };
    const graph = parsed.data;
    graph.timings.totalMs = ports.now() - started;
    if (graph.timings.totalMs > budget) {
      return { kind: "fallback", reason: "targeted-budget-exceeded" };
    }

    // Commit monotonic revision only on accepted targeted capture.
    this.#revisions.set(request.tabId, revision);
    this.#retain(request.tabId, { graph, ledger: patched.ledger });
    return {
      kind: "outcome",
      outcome: { status: "captured", graph, changes: patched.changes },
    };
  }

  // =========================================================================
  // 3. Bounded infinite-scroll loading (user-initiated)
  // =========================================================================

  /**
   * Performs user-initiated, bounded incremental scroll loading on one explicitly authorized tab.
   * Approved hard limits: max 3 attempts, max 10 seconds, max 100 new records, max 500 ms/capture.
   * Never scrolls unrelated background tabs, clicks controls, submits forms, or runs generated JS.
   */
  async loadMore(input: LoadMoreRequest): Promise<LoadMoreOutcome> {
    const request = loadMoreRequestSchema.parse(input);
    const ports = this.#ports;
    const started = ports.now();

    const maxAttempts = Math.min(
      request.maxAttempts ?? loadMoreLimits.maxScrollAttempts,
      loadMoreLimits.maxScrollAttempts,
    );
    const maxNewRecords = Math.min(
      request.maxNewRecords ?? loadMoreLimits.maxNewRecords,
      loadMoreLimits.maxNewRecords,
    );
    const maxDurationMs = Math.min(
      request.maxDurationMs ?? loadMoreLimits.maxOperationMs,
      loadMoreLimits.maxOperationMs,
    );
    const opDeadline = started + maxDurationMs;

    const makeOutcome = (
      status: LoadMoreStatus,
      stopReason: LoadMoreStopReason,
      fields: {
        navigationEpoch: number;
        scrollTarget: LoadMoreOutcome["scrollTarget"];
        scrollAttempts: number;
        initialRecords: number;
        newRecords: number;
        updatedRecords: number;
        duplicatesAvoided: number;
        endOfContentDetected: boolean;
        endOfContentSignal: string | null;
        graph: PageGraph | null;
        changes: GraphChanges | null;
        ineligibleReasons?: IneligibleReason[];
        error?: MorphErrorPayload | null;
        cancellationNote?: string | null;
      },
    ): LoadMoreOutcome => {
      const counts = fields.graph
        ? countUniqueRecords(fields.graph)
        : { total: fields.initialRecords, previouslyObserved: 0 };
      const outcome = loadMoreOutcomeSchema.parse({
        status,
        stopReason,
        tabId: request.tabId,
        pageInstanceId: request.pageInstanceId,
        navigationEpoch: fields.navigationEpoch,
        scrollTarget: fields.scrollTarget,
        scrollAttempts: fields.scrollAttempts,
        initialRecords: fields.initialRecords,
        newRecords: fields.newRecords,
        updatedRecords: fields.updatedRecords,
        duplicatesAvoided: fields.duplicatesAvoided,
        previouslyObservedRecords: counts.previouslyObserved,
        totalRecords: counts.total,
        durationMs: Math.max(0, ports.now() - started),
        endOfContentDetected: fields.endOfContentDetected,
        endOfContentSignal: fields.endOfContentSignal,
        graph: fields.graph,
        changes: fields.changes,
        ineligibleReasons: fields.ineligibleReasons ?? [],
        error: fields.error ?? null,
        cancellationNote: fields.cancellationNote ?? null,
      });
      this.#emit({ kind: "load-more-finished", outcome });
      return outcome;
    };

    const target = ports.target(request.tabId);
    if (!target) {
      return makeOutcome("failed", "tab-invalid", {
        navigationEpoch: 0,
        scrollTarget: "none",
        scrollAttempts: 0,
        initialRecords: 0,
        newRecords: 0,
        updatedRecords: 0,
        duplicatesAvoided: 0,
        endOfContentDetected: false,
        endOfContentSignal: null,
        graph: null,
        changes: null,
        error: fail("browser.unknown_tab", "The tab no longer exists.", false).toPayload(),
      });
    }
    if (target.pageInstanceId !== request.pageInstanceId) {
      return makeOutcome("cancelled", "navigated", {
        navigationEpoch: target.navigationEpoch,
        scrollTarget: "none",
        scrollAttempts: 0,
        initialRecords: 0,
        newRecords: 0,
        updatedRecords: 0,
        duplicatesAvoided: 0,
        endOfContentDetected: false,
        endOfContentSignal: null,
        graph: null,
        changes: null,
      });
    }
    if (target.lifecycle === "crashed") {
      return makeOutcome("failed", "renderer-crashed", {
        navigationEpoch: target.navigationEpoch,
        scrollTarget: "none",
        scrollAttempts: 0,
        initialRecords: 0,
        newRecords: 0,
        updatedRecords: 0,
        duplicatesAvoided: 0,
        endOfContentDetected: false,
        endOfContentSignal: null,
        graph: null,
        changes: null,
        error: fail("capture.failed", "The page renderer crashed.", true).toPayload(),
      });
    }
    if (target.lifecycle !== "ready") {
      return makeOutcome("failed", "tab-invalid", {
        navigationEpoch: target.navigationEpoch,
        scrollTarget: "none",
        scrollAttempts: 0,
        initialRecords: 0,
        newRecords: 0,
        updatedRecords: 0,
        duplicatesAvoided: 0,
        endOfContentDetected: false,
        endOfContentSignal: null,
        graph: null,
        changes: null,
        error: fail(
          "capture.not_ready",
          "The page is not ready for incremental loading.",
        ).toPayload(),
      });
    }

    // Enforce URL + network eligibility BEFORE any scrolling occurs.
    const network = ports.network(request.tabId, target.url);
    const early = mergeReasons(
      urlEligibility(target.url, this.#eligibilityOptions()),
      networkEligibility(network, target.url, this.#eligibilityOptions()),
    );
    if (early.length > 0) {
      this.forget(request.tabId);
      return makeOutcome("failed", "ineligible", {
        navigationEpoch: target.navigationEpoch,
        scrollTarget: "none",
        scrollAttempts: 0,
        initialRecords: 0,
        newRecords: 0,
        updatedRecords: 0,
        duplicatesAvoided: 0,
        endOfContentDetected: false,
        endOfContentSignal: null,
        graph: null,
        changes: null,
        ineligibleReasons: early,
      });
    }

    // Cancel any previous loader on this tab so two loadMore loops never overlap.
    this.#abortLoader(request.tabId, "user-cancelled");

    let triggerAbort!: () => void;
    const aborted = new Promise<"aborted">((resolve) => {
      triggerAbort = () => resolve("aborted");
    });
    const session: LoadMoreSession = {
      tabId: request.tabId,
      pageInstanceId: target.pageInstanceId,
      navigationEpoch: target.navigationEpoch,
      stopReason: null,
      cancellationNote: null,
      inPageScriptRunning: false,
      abort: (reason, note) => {
        if (session.stopReason) return;
        session.stopReason = reason;
        if (note) session.cancellationNote = note;
        else if (session.inPageScriptRunning) session.cancellationNote = LOGICAL_CANCEL_NOTE;
        triggerAbort();
      },
    };
    this.#loaders.set(request.tabId, session);

    let scrollTarget: LoadMoreOutcome["scrollTarget"] = "none";
    let scrollAttempts = 0;
    let initialRecords = 0;
    let newRecords = 0;
    let updatedRecords = 0;
    let duplicatesAvoided = 0;
    let consecutiveNoGrowth = 0;
    let endOfContentDetected = false;
    let endOfContentSignal: string | null = null;
    let latestGraph: PageGraph | null = null;
    let latestChanges: GraphChanges | null = null;

    const checkTabStillValid = (): LoadMoreStopReason | null => {
      if (session.stopReason) return session.stopReason;
      const now = ports.target(request.tabId);
      if (!now) return "tab-closed";
      if (now.lifecycle === "crashed") return "renderer-crashed";
      if (
        now.pageInstanceId !== target.pageInstanceId ||
        now.navigationEpoch !== target.navigationEpoch ||
        withoutFragment(now.url) !== withoutFragment(target.url)
      ) {
        return "navigated";
      }
      if (now.lifecycle !== "ready") return "tab-invalid";
      return null;
    };

    const statusForStop = (reason: LoadMoreStopReason): LoadMoreStatus => {
      switch (reason) {
        case "end-of-content":
          return "complete";
        case "no-growth":
          return "partial";
        case "max-attempts":
        case "max-records":
        case "time-budget":
        case "capture-budget":
          return "exhausted";
        case "user-cancelled":
        case "navigated":
        case "tab-closed":
          return "cancelled";
        case "tab-invalid":
        case "renderer-crashed":
        case "ineligible":
        case "error":
          return "failed";
      }
    };

    try {
      // Ensure a validated, eligible baseline graph exists before scrolling.
      const existing = this.#matchingRetained(
        request.tabId,
        target.pageInstanceId,
        target.navigationEpoch,
      );
      if (existing) {
        latestGraph = existing.graph;
      } else {
        try {
          const base = await this.#captureInternal(
            { tabId: request.tabId, pageInstanceId: target.pageInstanceId },
            { captureMode: "full", endOfContent: false },
          );
          if (base.status === "ineligible") {
            return makeOutcome("failed", "ineligible", {
              navigationEpoch: target.navigationEpoch,
              scrollTarget,
              scrollAttempts: 0,
              initialRecords: 0,
              newRecords: 0,
              updatedRecords: 0,
              duplicatesAvoided: 0,
              endOfContentDetected: false,
              endOfContentSignal: null,
              graph: null,
              changes: null,
              ineligibleReasons: base.reasons,
            });
          }
          latestGraph = base.graph;
        } catch (error) {
          const invalidReason = checkTabStillValid();
          const stopReason =
            invalidReason ??
            (error instanceof MorphError && error.code === "capture.timeout"
              ? "capture-budget"
              : error instanceof MorphError && error.code === "capture.cancelled"
                ? "user-cancelled"
                : error instanceof MorphError && error.code === "capture.stale"
                  ? "navigated"
                  : "error");
          return makeOutcome(statusForStop(stopReason), stopReason, {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts: 0,
            initialRecords: 0,
            newRecords: 0,
            updatedRecords: 0,
            duplicatesAvoided: 0,
            endOfContentDetected: false,
            endOfContentSignal: null,
            graph: latestGraph,
            changes: latestChanges,
            error: error instanceof MorphError ? error.toPayload() : null,
            cancellationNote: session.cancellationNote,
          });
        }
      }

      const seenRecordIds = collectUniqueRecordIds(latestGraph);
      initialRecords = seenRecordIds.size;

      // Perform up to `maxAttempts` bounded scroll attempts.
      while (scrollAttempts < maxAttempts) {
        const invalidBefore = checkTabStillValid();
        if (invalidBefore) {
          return makeOutcome(statusForStop(invalidBefore), invalidBefore, {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
            cancellationNote: session.cancellationNote,
          });
        }

        const remainingMs = opDeadline - ports.now();
        if (remainingMs <= 80) {
          return makeOutcome("exhausted", "time-budget", {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
          });
        }

        const settleTimeoutMs = Math.min(
          loadMoreLimits.settleTimeoutMs,
          Math.max(120, Math.floor(remainingMs - 150)),
        );
        const settleQuietMs = Math.min(loadMoreLimits.settleQuietMs, settleTimeoutMs);

        let stepResult: RawScrollStepResult;
        session.inPageScriptRunning = true;
        try {
          const raced = await this.#raceWithAbortAndDeadline(
            ports.run(request.tabId, scrollStepScript({ settleTimeoutMs, settleQuietMs })),
            aborted,
            opDeadline,
          );
          if (raced === "aborted") {
            const reason = session.stopReason ?? "user-cancelled";
            return makeOutcome(statusForStop(reason), reason, {
              navigationEpoch: target.navigationEpoch,
              scrollTarget,
              scrollAttempts,
              initialRecords,
              newRecords,
              updatedRecords,
              duplicatesAvoided,
              endOfContentDetected,
              endOfContentSignal,
              graph: latestGraph,
              changes: latestChanges,
              cancellationNote: session.cancellationNote ?? LOGICAL_CANCEL_NOTE,
            });
          }
          if (raced === "timeout") {
            return makeOutcome("exhausted", "time-budget", {
              navigationEpoch: target.navigationEpoch,
              scrollTarget,
              scrollAttempts,
              initialRecords,
              newRecords,
              updatedRecords,
              duplicatesAvoided,
              endOfContentDetected,
              endOfContentSignal,
              graph: latestGraph,
              changes: latestChanges,
              cancellationNote: LOGICAL_CANCEL_NOTE,
            });
          }
          const parsedStep = this.#parseScrollStep(raced.value);
          if (!parsedStep) {
            return makeOutcome("failed", "error", {
              navigationEpoch: target.navigationEpoch,
              scrollTarget,
              scrollAttempts,
              initialRecords,
              newRecords,
              updatedRecords,
              duplicatesAvoided,
              endOfContentDetected,
              endOfContentSignal,
              graph: latestGraph,
              changes: latestChanges,
              error: fail(
                "capture.invalid_result",
                "Scroll step returned an invalid result.",
                false,
              ).toPayload(),
            });
          }
          stepResult = parsedStep;
        } catch (error) {
          const invalidAfter = checkTabStillValid();
          const reason = invalidAfter ?? "error";
          return makeOutcome(statusForStop(reason), reason, {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
            error:
              reason === "error"
                ? error instanceof MorphError
                  ? error.toPayload()
                  : fail("capture.failed", "Scroll operation failed.").toPayload()
                : null,
            cancellationNote: session.cancellationNote,
          });
        } finally {
          session.inPageScriptRunning = false;
        }

        scrollTarget = stepResult.target;
        endOfContentDetected = stepResult.endOfContent;
        endOfContentSignal = stepResult.endOfContentSignal;

        const invalidAfterScroll = checkTabStillValid();
        if (invalidAfterScroll) {
          return makeOutcome(statusForStop(invalidAfterScroll), invalidAfterScroll, {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
            cancellationNote: session.cancellationNote,
          });
        }

        if (stepResult.target === "none" && !stepResult.domGrew) {
          if (stepResult.endOfContent) {
            return makeOutcome("complete", "end-of-content", {
              navigationEpoch: target.navigationEpoch,
              scrollTarget,
              scrollAttempts,
              initialRecords,
              newRecords,
              updatedRecords,
              duplicatesAvoided,
              endOfContentDetected: true,
              endOfContentSignal,
              graph: latestGraph,
              changes: latestChanges,
            });
          }
          return makeOutcome("partial", "no-growth", {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected: false,
            endOfContentSignal: null,
            graph: latestGraph,
            changes: latestChanges,
          });
        }

        scrollAttempts += 1;

        // Re-check time budget before invoking the bounded 500 ms capture.
        if (ports.now() >= opDeadline) {
          return makeOutcome("exhausted", "time-budget", {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
          });
        }

        let stepOutcome: CaptureOutcome;
        try {
          stepOutcome = await this.#captureInternal(
            { tabId: request.tabId, pageInstanceId: target.pageInstanceId },
            { captureMode: "full", endOfContent: stepResult.endOfContent },
          );
        } catch (error) {
          const invalidAfterCap = checkTabStillValid();
          const reason: LoadMoreStopReason =
            invalidAfterCap ??
            (error instanceof MorphError && error.code === "capture.timeout"
              ? "capture-budget"
              : error instanceof MorphError && error.code === "capture.cancelled"
                ? "user-cancelled"
                : error instanceof MorphError && error.code === "capture.stale"
                  ? "navigated"
                  : "error");
          return makeOutcome(statusForStop(reason), reason, {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
            error: error instanceof MorphError ? error.toPayload() : null,
            cancellationNote: session.cancellationNote,
          });
        }

        if (stepOutcome.status === "ineligible") {
          return makeOutcome("failed", "ineligible", {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: null,
            changes: null,
            ineligibleReasons: stepOutcome.reasons,
          });
        }

        latestGraph = stepOutcome.graph;
        latestChanges = stepOutcome.changes;
        let stepNetNew = 0;
        for (const id of collectUniqueRecordIds(latestGraph)) {
          if (!seenRecordIds.has(id)) {
            seenRecordIds.add(id);
            stepNetNew += 1;
          }
        }
        newRecords += stepNetNew;
        updatedRecords += stepOutcome.changes?.changed ?? 0;
        duplicatesAvoided += stepOutcome.changes?.duplicatesAvoided ?? 0;

        // Check early-stop conditions in strict priority order.
        const invalidNow = checkTabStillValid();
        if (invalidNow) {
          return makeOutcome(statusForStop(invalidNow), invalidNow, {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
            cancellationNote: session.cancellationNote,
          });
        }

        if (stepResult.endOfContent) {
          return makeOutcome("complete", "end-of-content", {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected: true,
            endOfContentSignal,
            graph: latestGraph,
            changes: latestChanges,
          });
        }

        if (newRecords >= maxNewRecords) {
          return makeOutcome("exhausted", "max-records", {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected: false,
            endOfContentSignal: null,
            graph: latestGraph,
            changes: latestChanges,
          });
        }

        if (ports.now() >= opDeadline) {
          return makeOutcome("exhausted", "time-budget", {
            navigationEpoch: target.navigationEpoch,
            scrollTarget,
            scrollAttempts,
            initialRecords,
            newRecords,
            updatedRecords,
            duplicatesAvoided,
            endOfContentDetected: false,
            endOfContentSignal: null,
            graph: latestGraph,
            changes: latestChanges,
          });
        }

        const stepGrew =
          stepNetNew > 0 ||
          stepResult.domGrew ||
          (stepOutcome.changes?.changed ?? 0) > 0 ||
          (stepOutcome.changes?.newDatasets ?? 0) > 0;
        if (!stepGrew) {
          consecutiveNoGrowth += 1;
          if (
            consecutiveNoGrowth >= loadMoreLimits.maxNoGrowthAttempts ||
            (!stepResult.moved && !stepResult.busy)
          ) {
            return makeOutcome("partial", "no-growth", {
              navigationEpoch: target.navigationEpoch,
              scrollTarget,
              scrollAttempts,
              initialRecords,
              newRecords,
              updatedRecords,
              duplicatesAvoided,
              endOfContentDetected: false,
              endOfContentSignal: null,
              graph: latestGraph,
              changes: latestChanges,
            });
          }
        } else {
          consecutiveNoGrowth = 0;
        }
      }

      return makeOutcome("exhausted", "max-attempts", {
        navigationEpoch: target.navigationEpoch,
        scrollTarget,
        scrollAttempts,
        initialRecords,
        newRecords,
        updatedRecords,
        duplicatesAvoided,
        endOfContentDetected,
        endOfContentSignal,
        graph: latestGraph,
        changes: latestChanges,
      });
    } finally {
      if (this.#loaders.get(request.tabId) === session) {
        this.#loaders.delete(request.tabId);
      }
    }
  }

  // =========================================================================
  // Internal helpers
  // =========================================================================

  #eligibilityOptions(): EligibilityOptions {
    return { allowLoopback: this.#allowLoopback };
  }

  #matchingRetained(
    tabId: TabId,
    pageInstanceId: number,
    navigationEpoch: number,
  ): RetainedEntry | null {
    const entry = this.#retained.get(tabId);
    if (!entry) return null;
    if (
      entry.graph.source.pageInstanceId !== pageInstanceId ||
      entry.graph.source.navigationEpoch !== navigationEpoch
    ) {
      return null;
    }
    return entry;
  }

  #toObservationState(session: ObservationSession): ObservationState {
    return {
      tabId: session.tabId,
      pageInstanceId: session.pageInstanceId,
      navigationEpoch: session.navigationEpoch,
      active: session.active,
      batchesProcessed: session.batchesProcessed,
      targetedCaptures: session.targetedCaptures,
      fullFallbackCaptures: session.fullFallbackCaptures,
      ignoredMutations: session.ignoredMutations,
      observedShadowRoots: session.observedShadowRoots,
      stopReason: session.stopReason,
    };
  }

  #emit(event: CaptureUpdateEvent): void {
    try {
      this.#onUpdate?.(event);
    } catch {
      // Listener errors must never disrupt capture lifecycle.
    }
  }

  #abortCapture(tabId: TabId, reason: MorphError): boolean {
    const flight = this.#inFlight.get(tabId);
    if (!flight) return false;
    this.#inFlight.delete(tabId);
    flight.abort(reason);
    return true;
  }

  #abortLoader(tabId: TabId, reason: LoadMoreStopReason): boolean {
    const loader = this.#loaders.get(tabId);
    if (!loader) return false;
    loader.abort(reason);
    return true;
  }

  #stopObserver(tabId: TabId, reason: ObservationStopReason, disconnectPage: boolean): boolean {
    const obs = this.#observers.get(tabId);
    if (!obs) return false;
    obs.stop(reason, disconnectPage);
    return true;
  }

  #ineligible(request: CaptureRequest, reasons: IneligibleReason[]): CaptureOutcome {
    this.forget(request.tabId);
    return {
      status: "ineligible",
      tabId: request.tabId,
      pageInstanceId: request.pageInstanceId,
      reasons,
    };
  }

  /** The document must be the one the capture started on, and no newer capture may exist. */
  #assertCurrent(request: CaptureRequest, before: CaptureTarget, revision: number): void {
    const now = this.#ports.target(request.tabId);
    if (!now) throw fail("capture.cancelled", "The tab closed during capture.", false);
    if (
      now.pageInstanceId !== before.pageInstanceId ||
      now.navigationEpoch !== before.navigationEpoch ||
      withoutFragment(now.url) !== withoutFragment(before.url)
    )
      throw fail("capture.stale", "The page changed while it was being read.");
    if (this.#revisions.get(request.tabId) !== revision)
      throw fail("capture.stale", "A newer capture of this tab superseded this one.");
  }

  #parseRaw(result: unknown): RawCapture {
    if (typeof result !== "string")
      throw fail("capture.invalid_result", "The capture script returned no result.", false);
    let json: unknown;
    try {
      json = JSON.parse(result);
    } catch {
      throw fail("capture.invalid_result", "The capture result was not valid JSON.", false);
    }
    const parsed = rawCaptureSchema.safeParse(json);
    if (!parsed.success)
      throw fail("capture.invalid_result", "The capture result failed validation.", false);
    return parsed.data;
  }

  #parseTargeted(result: unknown): RawTargetedCapture | null {
    if (typeof result !== "string") return null;
    try {
      const parsed = rawTargetedCaptureSchema.safeParse(JSON.parse(result));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  #parseMutationBatch(result: unknown): RawMutationBatch | null {
    if (typeof result !== "string") return null;
    try {
      const parsed = rawMutationBatchSchema.safeParse(JSON.parse(result));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  #parseScrollStep(result: unknown): RawScrollStepResult | null {
    if (typeof result !== "string") return null;
    try {
      const parsed = rawScrollStepResultSchema.safeParse(JSON.parse(result));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  #withDeadline<T>(work: Promise<T>, at: number): Promise<T> {
    const remaining = at - this.#ports.now();
    if (remaining <= 0)
      return Promise.reject(fail("capture.timeout", "No capture budget remained."));
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            fail(
              "capture.timeout",
              `The page did not respond within the ${this.#budgetMs} ms capture budget.`,
            ),
          ),
        remaining,
      );
      work.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  #raceWithAbortAndDeadline<T>(
    work: Promise<T>,
    aborted: Promise<"aborted">,
    deadlineAt: number,
  ): Promise<{ value: T } | "aborted" | "timeout"> {
    const remaining = deadlineAt - this.#ports.now();
    if (remaining <= 0) return Promise.resolve("timeout");
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve("timeout");
      }, remaining);
      aborted.then(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve("aborted");
      });
      work.then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ value });
        },
        (error: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  #retain(tabId: TabId, entry: RetainedEntry): void {
    this.#retained.delete(tabId);
    this.#retained.set(tabId, entry);
    while (this.#retained.size > this.#retainedGraphs) {
      const oldest = this.#retained.keys().next().value;
      if (oldest === undefined) break;
      this.forget(oldest);
    }
    if (this.#retained.has(tabId)) this.#onRetained?.(entry.graph);
  }
}
