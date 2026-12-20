import { destination, resolveItem } from "@morph/action-engine";
import { type CaptureService, urlEligibility } from "@morph/capture-engine";
import {
  type ContextPack,
  type LocalCollection,
  libraryVersion,
  type MediaResult,
  MorphError,
  maxWorkspaces,
  mediaRegistry,
  type SnapshotInfo,
  type SnapshotKey,
  sameSnapshot,
  type WorkspaceCommand,
  type WorkspaceEvent,
  type WorkspaceMediaRequest,
  type WorkspaceSource,
  type WorkspaceState,
  workspaceEventSchema,
} from "@morph/contracts";
import type { ApiSupervisor } from "./api-supervisor.js";
import type { BrowserController } from "./browser/controller.js";
import { gatherCollections } from "./collections.js";
import type { LocalContext } from "./context.js";
import type { ObservationLeases } from "./leases.js";
import type { MediaResolver } from "./media.js";

type Start = Extract<WorkspaceCommand, { type: "start" }>;
export interface WorkspacePorts {
  browser: Pick<BrowserController, "capturePage" | "execute">;
  /** The tab's current title, shown until a capture supplies the document title. */
  title: (tabId: string) => string;
  capture: Pick<CaptureService, "capture" | "cancel" | "observation">;
  leases: Pick<ObservationLeases, "for">;
  context: Pick<LocalContext, "inspect" | "status" | "valid" | "resolves" | "collection">;
  api: Pick<ApiSupervisor, "state" | "workspace">;
  eligible: (source: SnapshotInfo) => Promise<boolean>;
  emit: (event: WorkspaceEvent) => void;
  /** The shared, policy-checked image resolver (P14H). Absent where images cannot be loaded. */
  media?: Pick<MediaResolver, "resolve">;
}
const strict = { allowLoopback: false };
const running: readonly WorkspaceState[] = [
  "capturing",
  "confirming",
  "analyzing",
  "generating",
  "streaming",
];
function deny(message: string): never {
  throw new MorphError({
    code: "browser.invalid_operation",
    source: "desktop",
    retryable: false,
    message,
  });
}
const message = (error: unknown, fallback: string) =>
  error instanceof MorphError ? error.message : fallback;

/** One generation of one workspace. Refresh replaces it with a new job; nothing regenerates itself. */
class Job {
  readonly abort = new AbortController();
  readonly events = new Set<string>();
  readonly observed = new Set<string>();
  readonly sources: WorkspaceSource[];
  sequence = 0;
  state: WorkspaceState = "capturing";
  pack?: ContextPack;
  local: LocalCollection[] = [];
  last?: WorkspaceEvent;
  private confirmed: (() => void) | null = null;
  constructor(
    readonly request: Start,
    private ports: WorkspacePorts,
  ) {
    this.sources = request.sources.map((ref) => ({
      ...ref,
      title: ports.title(ref.tabId).slice(0, 1024),
      url: (ports.browser.capturePage(ref.tabId)?.url ?? "").slice(0, 8192),
      status: "pending",
      reason: null,
      key: null,
      evidence: 0,
      local: 0,
    }));
  }
  get owner() {
    return `workspace:${this.request.workspaceId}`;
  }
  get active() {
    return !this.abort.signal.aborted && running.includes(this.state);
  }
  keys() {
    return this.sources.flatMap((s) => (s.status === "captured" && s.key ? [s.key] : []));
  }
  identity() {
    const state = this.ports.api.state;
    if (state.state !== "ready" || !this.pack) return null;
    return JSON.stringify([
      this.keys(),
      this.pack.requestId,
      this.request.objective,
      state.health.models.analysis,
      state.health.models.generation,
      libraryVersion,
    ]);
  }
  send(
    state: WorkspaceState,
    text: string,
    extra: Pick<
      WorkspaceEvent,
      "program" | "pack" | "collections" | "intent" | "metrics" | "diagnostics"
    > = {},
  ) {
    if (this.abort.signal.aborted) return;
    this.state = state;
    const { workspaceId, generationId, title, objective } = this.request;
    const event = workspaceEventSchema.parse({
      workspaceId,
      generationId,
      title,
      objective,
      state,
      message: text,
      sequence: ++this.sequence,
      sources: this.sources,
      library: libraryVersion,
      ...extra,
    });
    // Rehydration keeps the pinned pack, local collections and the last valid program.
    this.last = { ...this.last, ...event };
    this.ports.emit(event);
  }
  stop(
    state: "cancelled" | "stale" | "failed",
    text: string,
    diagnostics?: WorkspaceEvent["diagnostics"],
  ) {
    if (this.abort.signal.aborted) return;
    const capturing = this.state === "capturing";
    this.send(state, text, { diagnostics });
    this.abort.abort();
    this.events.clear();
    if (capturing)
      for (const s of this.sources)
        if (s.status === "capturing") this.ports.capture.cancel(s.tabId);
    this.release();
  }
  private release() {
    const observe = this.ports.leases.for(this.owner);
    for (const tabId of this.observed) {
      const source = this.sources.find((s) => s.tabId === tabId);
      if (!source) continue;
      void observe
        .observe({ tabId, pageInstanceId: source.pageInstanceId, enabled: false })
        .catch(() => performance.mark("morph.workspace.observer.release.failed"));
    }
    this.observed.clear();
  }
  private exclude(
    source: WorkspaceSource,
    reason: string,
    status: WorkspaceSource["status"] = "excluded",
  ) {
    source.status = status;
    source.reason = reason.slice(0, 200);
    source.key = null;
  }
  unavailable() {
    const { api } = this.ports;
    if (api.state.state !== "ready")
      return "Morph can't reach its local service right now. Browsing still works.";
    if (api.state.health.gatewayCredential !== "configured")
      return "Morph isn't set up in this build, so it can't compare tabs.";
    if (api.state.health.workspacePaused) return "Comparing tabs is paused for now.";
    return null;
  }
  /** The user chose to continue with the sources that remain. */
  confirm() {
    if (this.state !== "confirming" || !this.confirmed || this.abort.signal.aborted)
      deny("Nothing is waiting for confirmation.");
    this.confirmed();
    this.confirmed = null;
  }
  /**
   * A selected source became unavailable. Comparing fewer sources can change what the user
   * asked for, so the workspace names what is missing and waits. It never continues by itself.
   */
  private async confirmReduced(lost: WorkspaceSource[], kept: number) {
    const names = lost.map((s) => `${s.title || "A source"} (${s.reason ?? "unavailable"})`);
    const total = this.sources.length;
    this.send(
      "confirming",
      `${names.join("; ")} ${lost.length === 1 ? "is" : "are"} unavailable. Continue with ${kept} of ${total} sources, or stop and choose the tabs again.`.slice(
        0,
        2000,
      ),
    );
    const signal = this.abort.signal;
    await new Promise<void>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      this.confirmed = () => {
        signal.removeEventListener("abort", abort);
        resolve();
      };
      signal.addEventListener("abort", abort, { once: true });
    });
  }
  /** A source whose pinned snapshot no longer matches its tab, with the reason. */
  changed() {
    const { browser, context } = this.ports;
    for (const source of this.sources) {
      if (source.status !== "captured" || !source.key) continue;
      const page = browser.capturePage(source.tabId);
      if (!page?.contents) this.exclude(source, "The tab was closed.", "closed");
      else if (
        page.pageInstanceId !== source.pageInstanceId ||
        page.navigationEpoch !== source.navigationEpoch
      )
        this.exclude(source, "The tab moved to another page.", "navigated");
      else if (!context.valid(source.key))
        this.exclude(source, "The page changed after it was captured.", "updated");
      else continue;
      return source;
    }
    return null;
  }
  /** Re-checks every pinned source, including its current eligibility. Stale stops the job. */
  async verify() {
    this.abort.signal.throwIfAborted();
    const changed = this.changed();
    if (changed) this.stop("stale", `${changed.title || "A source"} changed. Refresh to continue.`);
    for (const info of this.pack?.sources ?? []) {
      this.abort.signal.throwIfAborted();
      if (!(await this.ports.eligible(info)) || !this.ports.context.valid(info.key))
        this.stop("stale", "A source is no longer eligible. Refresh to continue.");
    }
    this.abort.signal.throwIfAborted();
  }
  /** Reuses an observed, current pin or captures the tab. Observation keeps the pin honest. */
  private async read(source: WorkspaceSource) {
    const { browser, capture, context, eligible } = this.ports;
    const { tabId, pageInstanceId, navigationEpoch } = source;
    const signal = this.abort.signal;
    const page = browser.capturePage(tabId);
    if (!page) return this.exclude(source, "The tab was closed.", "closed");
    if (page.pageInstanceId !== pageInstanceId || page.navigationEpoch !== navigationEpoch)
      return this.exclude(source, "The tab moved to another page.", "navigated");
    if (!page.contents || page.lifecycle !== "ready")
      return this.exclude(source, "The tab has not finished loading.");
    if (urlEligibility(page.url, strict).length)
      return this.exclude(source, "Only eligible public HTTPS pages can be used.");
    const find = async (match: (key: SnapshotKey) => boolean) =>
      (await context.status()).snapshots.find(
        (s) =>
          s.key.tabId === tabId &&
          s.key.pageInstanceId === pageInstanceId &&
          s.key.navigationEpoch === navigationEpoch &&
          match(s.key),
      );
    const observer = capture.observation(tabId);
    let info =
      observer?.active && observer.pageInstanceId === pageInstanceId
        ? await find(() => true)
        : undefined;
    signal.throwIfAborted();
    if (!info) {
      const outcome = await capture.capture({ tabId, pageInstanceId });
      signal.throwIfAborted();
      if (outcome.status === "ineligible")
        return this.exclude(source, "This page is ineligible for public processing.");
      info = await find((key) => key.captureId === outcome.graph.captureId);
      signal.throwIfAborted();
    }
    // The tab may have navigated or closed while it was being read.
    const after = browser.capturePage(tabId);
    if (!after?.contents) return this.exclude(source, "The tab was closed.", "closed");
    if (after.pageInstanceId !== pageInstanceId || after.navigationEpoch !== navigationEpoch)
      return this.exclude(source, "The tab moved to another page.", "navigated");
    if (!info) return this.exclude(source, "The captured page is no longer available.", "updated");
    const observing = await this.ports.leases
      .for(this.owner)
      .observe({ tabId, pageInstanceId, enabled: true });
    if (observing.active) this.observed.add(tabId);
    if (signal.aborted) this.release();
    signal.throwIfAborted();
    if (!observing.active) return this.exclude(source, "Could not verify page changes.");
    if (!(await eligible(info)) || !context.valid(info.key))
      return this.exclude(source, "This page is no longer eligible.");
    signal.throwIfAborted();
    source.key = info.key;
    source.title = (info.title || source.title).slice(0, 1024);
    source.url = info.url;
    source.status = "captured";
    source.reason = null;
  }
  private count(pack: ContextPack, local: readonly LocalCollection[]) {
    for (const source of this.sources) {
      const key = source.key;
      if (source.status !== "captured" || !key) continue;
      const evidence = pack.records.filter((r) => sameSnapshot(key, r.reference));
      const held = new Set(evidence.map((r) => JSON.stringify(r.reference)));
      for (const c of local)
        if (sameSnapshot(c.key, key))
          for (const r of c.records) held.add(JSON.stringify(r.reference));
      source.evidence = evidence.length;
      source.local = held.size;
      if (!evidence.length) source.reason = "No relevant content was selected from this source.";
    }
  }
  async run() {
    const { generationId, objective } = this.request;
    const { api, context } = this.ports;
    const signal = this.abort.signal;
    const limit = () =>
      setTimeout(() => this.stop("failed", "The workspace timed out. Try again."), 150000);
    let timer = limit();
    try {
      this.send("capturing", "Checking the selected sources…");
      const unavailable = this.unavailable();
      if (unavailable) return this.stop("failed", unavailable);
      for (const source of this.sources) {
        signal.throwIfAborted();
        source.status = "capturing";
        this.send("capturing", `Reading ${source.title || "a source"}…`);
        try {
          await this.read(source);
        } catch (error) {
          signal.throwIfAborted();
          this.exclude(source, message(error, "This source could not be read."));
        }
      }
      const keys = this.keys();
      if (!keys.length) return this.stop("failed", "None of the selected sources could be used.");
      const lost = this.sources.filter((s) => s.status !== "captured");
      if (lost.length) {
        // Waiting for the user is not processing time.
        clearTimeout(timer);
        await this.confirmReduced(lost, keys.length);
        signal.throwIfAborted();
        timer = limit();
        this.send("capturing", `Continuing with ${keys.length} of ${this.sources.length} sources…`);
      }
      const { pack } = await context.inspect({ sources: keys, objective });
      signal.throwIfAborted();
      if (!pack.records.length)
        return this.stop("failed", "No matching content was captured. Try words from the pages.");
      this.pack = pack;
      const { summaries, local } = await gatherCollections(context, pack, signal);
      this.local = local;
      for (const record of [...pack.records, ...local.flatMap((c) => c.records)]) {
        signal.throwIfAborted();
        if (!(await context.resolves(record.reference)))
          return this.stop("stale", "A source is no longer available. Refresh to continue.");
      }
      this.count(pack, local);
      // P14H: registered source images start downloading while analysis and generation run,
      // through the same bounded resolver the view later reads from, each from its own snapshot.
      for (const asset of mediaRegistry(pack.records).slice(0, 8)) {
        const record = pack.records[asset.index];
        if (record) void this.ports.media?.resolve(record.reference.snapshotId, asset);
      }
      await this.verify();
      const late = this.unavailable();
      if (late) return this.stop("failed", late);
      const identity = this.identity();
      await api.workspace(
        { generationId, consent: true, pack, collections: summaries },
        signal,
        async (frame) => {
          signal.throwIfAborted();
          const changed = this.changed();
          if (changed)
            return this.stop(
              "stale",
              `${changed.title || "A source"} changed. Refresh to continue.`,
            );
          switch (frame.state) {
            case "failed":
            case "cancelled":
              this.stop(frame.state, frame.error.message, frame.diagnostics);
              break;
            case "analyzing":
              this.send("analyzing", "Comparing the sources…");
              break;
            case "review":
              await this.verify();
              this.send("generating", "Composing the workspace…", {
                intent: frame.plan.intent,
                pack,
                collections: local,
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
              this.send("streaming", "Building the workspace…", { program: frame.program });
              break;
            case "completed":
              await this.verify();
              if (
                !identity ||
                this.identity() !== identity ||
                api.state.state !== "ready" ||
                frame.metrics.model !== api.state.health.models.generation ||
                frame.metrics.analysis.model !== api.state.health.models.analysis
              )
                return this.stop("stale", "The model configuration changed. Refresh to continue.");
              this.send("completed", "", {
                program: frame.program,
                metrics: frame.metrics,
                diagnostics: frame.diagnostics,
              });
              break;
          }
        },
      );
    } catch (error) {
      if (!signal.aborted)
        this.stop(
          "failed",
          message(error, "Workspace unavailable. Check the connection and try again."),
        );
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Multi-tab intelligence workspaces (AD-46). Main validates every selected tab, pins one snapshot
 * per source for the generation, and marks the workspace stale when a source changes. It never
 * captures unselected tabs, substitutes newer content, or regenerates without a user request.
 */
export class WorkspaceCoordinator {
  private readonly jobs = new Map<string, Job>();
  constructor(private ports: WorkspacePorts) {}
  observationEnded(tabId: string) {
    for (const job of this.jobs.values()) {
      if (!job.observed.has(tabId) || job.abort.signal.aborted) continue;
      job.observed.delete(tabId);
      job.stop("stale", "Page observation stopped. Refresh to verify the sources.");
    }
  }
  prune() {
    for (const job of this.jobs.values()) {
      if (job.abort.signal.aborted) continue;
      const changed = job.changed();
      if (changed)
        job.stop(
          "stale",
          `${changed.title || "A source"} changed. Refresh to use current content.`,
        );
    }
  }
  list() {
    return [...this.jobs.values()].flatMap((job) => (job.last ? [job.last] : []));
  }
  /** Stops generations in flight; completed workspaces keep their pinned result. */
  interrupt(text: string) {
    for (const job of this.jobs.values()) if (job.active) job.stop("cancelled", text);
  }
  close() {
    for (const job of this.jobs.values()) job.stop("cancelled", "Window closed.");
    this.jobs.clear();
  }
  /**
   * One registered image of the requesting workspace generation's pinned pack (P14H), as for
   * single-tab Morph. The request names an asset id only. The generation must still be the
   * workspace's current one, every pinned source still valid and the image's own evidence still
   * resolvable; anything else is reported as stale or unregistered, never substituted.
   */
  async media(request: WorkspaceMediaRequest): Promise<MediaResult> {
    const { context } = this.ports;
    const unavailable = (reason: "stale" | "unregistered"): MediaResult => ({
      status: "unavailable",
      asset: request.asset,
      reason,
    });
    const job = this.jobs.get(request.workspaceId);
    const pack = job?.pack;
    if (
      !job ||
      !pack ||
      job.abort.signal.aborted ||
      job.request.generationId !== request.generationId ||
      !["generating", "streaming", "completed"].includes(job.state) ||
      !pack.sources.every((source) => context.valid(source.key))
    )
      return unavailable("stale");
    const asset = mediaRegistry(pack.records).find((a) => a.id === request.asset);
    const record = asset && pack.records[asset.index];
    if (!asset || !record || !this.ports.media) return unavailable("unregistered");
    if (!(await context.resolves(record.reference))) return unavailable("stale");
    return this.ports.media.resolve(record.reference.snapshotId, asset);
  }
  async command(cmd: WorkspaceCommand) {
    const { browser, context } = this.ports;
    const job = this.jobs.get(cmd.workspaceId);
    if (cmd.type === "close") {
      job?.stop("cancelled", "Workspace closed.");
      this.jobs.delete(cmd.workspaceId);
      return;
    }
    if (cmd.type === "start") {
      if (job?.request.generationId === cmd.generationId) deny("Generation already started.");
      if ([...this.jobs.values()].some((j) => j !== job && j.active))
        deny("Another workspace is still generating. Stop it first.");
      if (!job && this.jobs.size >= maxWorkspaces)
        deny("Close a workspace first. A session keeps up to eight.");
      // Refresh is explicit and supersedes the previous generation of this workspace only.
      job?.stop("cancelled", "Replaced by a refreshed workspace.");
      const next = new Job(cmd, this.ports);
      this.jobs.set(cmd.workspaceId, next);
      void next.run();
      return;
    }
    if (!job || job.request.generationId !== cmd.generationId) deny("This request expired.");
    if (cmd.type === "cancel") {
      job.stop("cancelled", "Workspace stopped.");
      return;
    }
    if (cmd.type === "continue") {
      job.confirm();
      return;
    }
    const pack = job.pack;
    if (
      !pack ||
      job.state !== "completed" ||
      job.abort.signal.aborted ||
      job.events.has(cmd.eventId)
    )
      deny("Refresh this workspace first.");
    job.events.add(cmd.eventId);
    let item: ReturnType<typeof resolveItem>;
    let url: string;
    try {
      item = resolveItem(pack.records, cmd.alias, job.local);
      url = destination(pack, cmd.alias, cmd.destination, job.local);
    } catch {
      return deny("Source unavailable.");
    }
    const reference = item.record.reference;
    const source = job.sources.find((s) => s.key && sameSnapshot(s.key, reference));
    await job.verify();
    const current = () =>
      this.jobs.get(cmd.workspaceId) === job &&
      job.state === "completed" &&
      !!source?.key &&
      context.valid(source.key);
    if (
      !current() ||
      urlEligibility(url, strict).length ||
      !(await context.resolves(reference)) ||
      !current()
    )
      deny("Source unavailable.");
    await browser.execute({ type: "tab.create", input: url, activate: true });
  }
}
