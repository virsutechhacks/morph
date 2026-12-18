import {
  CAPTURE_BUDGET_MS,
  type CaptureOutcome,
  type CaptureRequest,
  captureRequestSchema,
  type GraphChanges,
  type IneligibleReason,
  MorphError,
  type MorphErrorCode,
  type PageGraph,
  pageGraphSchema,
  type RawCapture,
  rawCaptureSchema,
  type TabId,
  type TabLifecycle,
} from "@morph/contracts";
import { buildPageGraph, diffGraphs } from "@morph/page-graph";
import {
  documentEligibility,
  type EligibilityOptions,
  mergeReasons,
  type NetworkFacts,
  networkEligibility,
  urlEligibility,
} from "./eligibility.js";
import { captureScript } from "./script.js";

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

/** What the capture service needs from the browser host. Electron implements it in main. */
export interface CapturePorts {
  target(tabId: TabId): CaptureTarget | null;
  network(tabId: TabId, url: string): NetworkFacts | null;
  /** Runs the fixed capture script in the tab's isolated world and returns its string result. */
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
}

/** Time kept for validation, diffing and the response after the graph is built. */
const VALIDATION_RESERVE_MS = 60;

const fail = (code: MorphErrorCode, message: string, retryable = true): MorphError =>
  new MorphError({ code, message, source: "desktop", retryable });

const withoutFragment = (value: string) => {
  const hash = value.indexOf("#");
  return hash === -1 ? value : value.slice(0, hash);
};

/**
 * Captures a tab's rendered page into a validated Semantic Page Graph within the approved budget
 * (AD-42). Every capture is attributed to the tab, page instance, navigation epoch and a per-tab
 * revision; a result whose document changed while it ran, or that a newer capture of the same tab
 * superseded, is rejected as stale. Graphs live in memory only.
 *
 * A capture in flight ends as soon as it can no longer succeed: when it is cancelled, superseded,
 * its tab closes or crashes, or its document changes. The extractor already running in the page
 * cannot be interrupted (it is synchronous and stops itself within its own time limit); its late
 * result is discarded.
 */
export class CaptureService {
  readonly #ports: CapturePorts;
  readonly #options: Required<CaptureServiceOptions>;
  readonly #revisions = new Map<TabId, number>();
  readonly #graphs = new Map<TabId, PageGraph>();
  readonly #inFlight = new Map<TabId, InFlight>();

  constructor(ports: CapturePorts, options: CaptureServiceOptions) {
    this.#ports = ports;
    this.#options = {
      budgetMs: CAPTURE_BUDGET_MS,
      retainedGraphs: 8,
      ...options,
    };
  }

  /** The latest graph captured for a tab's current page instance, if any. */
  latest(tabId: TabId, pageInstanceId: number): PageGraph | null {
    const graph = this.#graphs.get(tabId);
    return graph && graph.source.pageInstanceId === pageInstanceId ? graph : null;
  }

  /** Drops what is held for a tab: on close, and when its document changes. */
  forget(tabId: TabId): void {
    this.#graphs.delete(tabId);
  }

  /** Releases a tab entirely when it closes, ending its capture in flight. */
  release(tabId: TabId): void {
    this.#abort(tabId, fail("capture.cancelled", "The tab closed during capture.", false));
    this.#graphs.delete(tabId);
    this.#revisions.delete(tabId);
  }

  /** Cancels the tab's capture in flight. Returns whether there was one. */
  cancel(tabId: TabId): boolean {
    return this.#abort(tabId, fail("capture.cancelled", "The capture was cancelled.", false));
  }

  /**
   * Follows the browser model's documents. Closed tabs are released; a capture in flight ends
   * when its tab's renderer crashed or its document changed; graphs of documents a tab has
   * since left are dropped.
   */
  prune(documents: Iterable<LiveDocument>): void {
    const live = new Map<TabId, LiveDocument>();
    for (const document of documents) live.set(document.tabId, document);
    for (const tabId of new Set([...this.#revisions.keys(), ...this.#inFlight.keys()]))
      if (!live.has(tabId)) this.release(tabId);
    for (const [tabId, flight] of [...this.#inFlight]) {
      const now = live.get(tabId);
      if (!now) continue;
      if (now.lifecycle === "crashed")
        this.#abort(tabId, fail("capture.failed", "The page stopped responding during capture."));
      else if (
        now.pageInstanceId !== flight.target.pageInstanceId ||
        now.navigationEpoch !== flight.target.navigationEpoch
      )
        this.#abort(tabId, fail("capture.stale", "The page changed while it was being read."));
    }
    for (const [tabId, graph] of [...this.#graphs])
      if (live.get(tabId)?.pageInstanceId !== graph.source.pageInstanceId)
        this.#graphs.delete(tabId);
  }

  async capture(input: CaptureRequest): Promise<CaptureOutcome> {
    const request = captureRequestSchema.parse(input);
    const ports = this.#ports;
    const budget = this.#options.budgetMs;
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
      urlEligibility(target.url, this.#options),
      networkEligibility(network, target.url, this.#options),
    );
    if (early.length > 0) return this.#ineligible(request, early);

    const revision = (this.#revisions.get(request.tabId) ?? 0) + 1;
    this.#revisions.set(request.tabId, revision);
    // A newer capture of the same tab supersedes the one in flight.
    this.#abort(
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
      return await this.#run(
        request,
        target,
        network,
        revision,
        flight,
        stopped,
        started,
        deadline,
      );
    } finally {
      if (this.#inFlight.get(request.tabId) === flight) this.#inFlight.delete(request.tabId);
    }
  }

  async #run(
    request: CaptureRequest,
    target: CaptureTarget,
    network: NetworkFacts | null,
    revision: number,
    flight: InFlight,
    stopped: Promise<never>,
    started: number,
    deadline: number,
  ): Promise<CaptureOutcome> {
    const ports = this.#ports;
    const budget = this.#options.budgetMs;
    let result: unknown;
    const runStarted = ports.now();
    try {
      result = await this.#withDeadline(
        Promise.race([ports.run(request.tabId, captureScript()), stopped]),
        deadline - VALIDATION_RESERVE_MS,
      );
    } catch (error) {
      // Why the capture was stopped outranks how the script's promise happened to end.
      if (flight.reason) throw flight.reason;
      if (error instanceof MorphError) throw error;
      this.#assertCurrent(request, target, revision);
      throw fail("capture.failed", "The page could not be read.", true);
    }
    if (flight.reason) throw flight.reason;
    const scriptMs = ports.now() - runStarted;
    const capturedAt = ports.clock().toISOString();
    this.#assertCurrent(request, target, revision);

    const raw = this.#parse(result);
    if (withoutFragment(raw.url) !== withoutFragment(target.url))
      throw fail("capture.stale", "The page changed while it was being read.");
    const late = documentEligibility(raw.signals, raw.contentType);
    if (late.length > 0) return this.#ineligible(request, late);
    if (raw.withheld)
      throw fail("capture.invalid_result", "The capture withheld content without a reason.", false);

    const buildStarted = ports.now();
    const body = buildPageGraph(raw, {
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
    const buildMs = ports.now() - buildStarted;
    const parsed = pageGraphSchema.safeParse({
      ...body,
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

    const previous = this.latest(request.tabId, target.pageInstanceId);
    const changes: GraphChanges | null = previous ? diffGraphs(previous, graph) : null;
    this.#retain(request.tabId, graph);
    return { status: "captured", graph, changes };
  }

  #abort(tabId: TabId, reason: MorphError): boolean {
    const flight = this.#inFlight.get(tabId);
    if (!flight) return false;
    this.#inFlight.delete(tabId);
    flight.abort(reason);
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
    // However the closing is noticed first (the script failing, or the model's update), a tab that
    // closes during capture reports one outcome.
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

  #parse(result: unknown): RawCapture {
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
              `The page did not respond within the ${this.#options.budgetMs} ms capture budget.`,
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

  #retain(tabId: TabId, graph: PageGraph): void {
    this.#graphs.delete(tabId);
    this.#graphs.set(tabId, graph);
    while (this.#graphs.size > this.#options.retainedGraphs) {
      const oldest = this.#graphs.keys().next().value;
      if (oldest === undefined) break;
      this.#graphs.delete(oldest);
    }
  }
}
