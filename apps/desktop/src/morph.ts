import { destination, resolveItem } from "@morph/action-engine";
import { type CaptureService, urlEligibility } from "@morph/capture-engine";
import {
  type ContextPack,
  type LocalCollection,
  libraryVersion,
  type MorphCommand,
  MorphError,
  type MorphEvent,
  type SnapshotInfo,
  type SnapshotKey,
} from "@morph/contracts";
import type { ApiSupervisor } from "./api-supervisor.js";
import type { BrowserController } from "./browser/controller.js";
import { gatherCollections } from "./collections.js";
import type { LocalContext } from "./context.js";

type Start = Extract<MorphCommand, { type: "start" }>;
interface Ports {
  browser: Pick<
    BrowserController,
    "capturePage" | "activeTabId" | "isMorph" | "setMorph" | "execute"
  >;
  capture: Pick<CaptureService, "capture" | "loadMore" | "cancel" | "observe">;
  context: Pick<LocalContext, "inspect" | "status" | "valid" | "resolves" | "collection">;
  api: Pick<ApiSupervisor, "state" | "generate">;
  eligible: (source: SnapshotInfo) => Promise<boolean>;
  emit: (event: MorphEvent) => void;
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
  collections: LocalCollection[] = [];
  // One validated session entry per live tab. Refresh always replaces it.
  cache?: { identity: string; program: string };
  identity() {
    const state = this.ports.api.state;
    if (state.state !== "ready" || !this.pack || !this.key) return null;
    return JSON.stringify([
      this.key,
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
  constructor(
    readonly request: Start,
    private ports: Ports,
  ) {}
  send(
    state: MorphEvent["state"],
    message: string,
    extra: Pick<
      MorphEvent,
      "program" | "intent" | "pack" | "collections" | "metrics" | "diagnostics"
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
      ...extra,
    });
  }
  stop(
    state: "cancelled" | "stale" | "failed",
    message: string,
    diagnostics?: MorphEvent["diagnostics"],
  ) {
    if (this.abort.signal.aborted) return;
    const cancel = this.state === "loading" || this.state === "capturing";
    this.send(state, message, { diagnostics });
    this.abort.abort();
    delete this.cache;
    delete this.pack;
    this.collections = [];
    this.events.clear();
    if (cancel) this.ports.capture.cancel(this.request.tabId);
    this.disconnect();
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
  async run() {
    const { tabId, pageInstanceId, objective, generationId } = this.request;
    const { api, capture, context } = this.ports;
    const timer = setTimeout(
      () => this.stop("failed", "Morph timed out. Try again from Original."),
      85000,
    );
    try {
      this.send("capturing", "Checking this page…");
      if (api.state.state !== "ready")
        return this.stop("failed", "The local API is unavailable. Browsing still works.");
      if (api.state.health.gatewayCredential !== "configured")
        return this.stop("failed", "Gateway credential unavailable. Continue in Original.");
      if (api.state.health.generationPaused)
        return this.stop("failed", "Gateway benchmarking is paused.");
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
      const { pack } = await context.inspect({ sources: [key], objective });
      this.abort.signal.throwIfAborted();
      if (!pack.records.length)
        return this.stop("failed", "No matching content was captured. Try words from the page.");
      this.pack = pack;
      const { summaries, local } = await gatherCollections(context, pack, this.abort.signal);
      this.collections = local;
      for (const record of [...pack.records, ...local.flatMap((c) => c.records)]) {
        this.abort.signal.throwIfAborted();
        if (!(await context.resolves(record.reference)))
          return this.stop("stale", "A source is no longer available.");
      }
      await this.verify();
      if (api.state.state !== "ready")
        return this.stop("failed", "The local API is unavailable. Browsing still works.");
      if (api.state.health.gatewayCredential !== "configured")
        return this.stop("failed", "Gateway credential unavailable. Continue in Original.");
      const identity = this.identity();
      await api.generate(
        { generationId, consent: true, pack, collections: summaries },
        this.abort.signal,
        async (frame) => {
          this.abort.signal.throwIfAborted();
          if (!context.valid(key))
            return this.stop("stale", "The captured page changed. Refresh to continue.");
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
              this.send("generating", "Composing the interface…", {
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
              this.send("streaming", "Building the interface…", { program: frame.program });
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
                return this.stop("stale", "The model configuration changed. Refresh this page.");
              this.cache = { identity, program: frame.program };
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
  observationEnded(tabId: string) {
    const job = this.jobs.get(tabId);
    if (!job?.observing) return;
    job.observing = false;
    job.stop("stale", "Page observation stopped. Refresh to verify the source.");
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
      } else if (
        job.cache &&
        this.ports.api.state.state === "ready" &&
        job.cache.identity !== job.identity()
      ) {
        job.stop("stale", "The interface configuration changed. Refresh to continue.");
      } else if (job.key && !context.valid(job.key)) {
        job.stop("stale", "The source changed. Refresh to use the latest evidence.");
      }
    }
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
      this.prune();
      return;
    }
    if (!browser.isMorph(id)) deny("Open Morph first.");
    const job = this.jobs.get(id);
    if (cmd.type === "start") {
      if (urlEligibility(page.url, { allowLoopback: false }).length)
        deny("Only eligible public HTTPS pages can be processed.");
      if (job?.request.generationId === cmd.generationId) deny("Generation already started.");
      job?.stop("cancelled", "Replaced by a new request.");
      const next = new Job(cmd, this.ports);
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
