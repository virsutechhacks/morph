import { randomUUID } from "node:crypto";
import { assembleContext } from "@morph/context-engine";
import {
  type ContextRequest,
  type DurableReference,
  MorphError,
  type PageGraph,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import { DatabaseClient } from "@morph/persistence";

const unavailable = () =>
  new MorphError({
    code: "context.unavailable",
    source: "persistence",
    message: "The local index is unavailable. Capture the page again.",
    retryable: true,
  });

/** Main owns the live pins only. No graph, query, or website text goes into the browser session. */
export class LocalContext {
  readonly #session = randomUUID();
  readonly #pins = new Map<string, SnapshotKey>();
  readonly #failed = new Set<string>();
  readonly #db: DatabaseClient;
  constructor(
    options: { directory: string; allowLoopback: boolean },
    private readonly current: (key: SnapshotKey) => boolean,
    private readonly changed: (tabId: string) => void,
  ) {
    this.#db = new DatabaseClient(options);
    void this.#db.request({ op: "status" }).then(
      () => performance.mark("morph.sqlite.fts5.ready"),
      () => performance.mark("morph.sqlite.fts5.failed"),
    );
  }
  retain(graph: PageGraph) {
    const { tabId, pageInstanceId, navigationEpoch, captureRevision } = graph.source;
    const key = {
      sessionId: this.#session,
      snapshotId: randomUUID(),
      captureId: graph.captureId,
      tabId,
      pageInstanceId,
      navigationEpoch,
      captureRevision,
    };
    this.#pins.set(tabId, key);
    this.#failed.delete(tabId);
    void this.#db.request({ op: "write", key, graph }).then(
      () => {
        if (this.#pins.get(tabId) === key) this.changed(tabId);
      },
      () => {
        if (this.#pins.get(tabId) !== key) return;
        this.#failed.add(tabId);
        this.changed(tabId);
      },
    );
  }
  forget(tabId: string) {
    this.#pins.delete(tabId);
    this.#failed.delete(tabId);
    this.changed(tabId);
    // If an invalidation cannot be delivered, drop all transient data rather than
    // keeping inaccessible content alive after tab close or an eligibility change.
    void this.#db.request({ op: "forget", sessionId: this.#session, tabId }).catch(async () => {
      await this.#db.restart();
      for (const id of this.#pins.keys()) {
        this.#failed.add(id);
        this.changed(id);
      }
    });
  }
  /** The current pinned snapshot of a tab, if its write has not failed (P14G rebase). */
  pinned(tabId: string): SnapshotKey | null {
    const pin = this.#pins.get(tabId);
    return pin && !this.#failed.has(tabId) ? pin : null;
  }
  valid(key: SnapshotKey) {
    const pin = this.#pins.get(key.tabId);
    return !!pin && sameSnapshot(pin, key) && !this.#failed.has(key.tabId) && this.current(key);
  }
  async status() {
    const state = await this.#db.request({ op: "status" }).catch(() => {
      throw unavailable();
    });
    const snapshots = state.snapshots.filter((s) => this.valid(s.key));
    const failedTabs = [...this.#pins.values()]
      .filter((k) => this.current(k) && !snapshots.some((s) => sameSnapshot(k, s.key)))
      .map((k) => k.tabId);
    return { ...state, snapshots, failedTabs };
  }
  async inspect(request: ContextRequest) {
    return assembleContext(
      request,
      (key, objective) =>
        this.#db.request({ op: "search", key, objective }).catch(() => {
          throw unavailable();
        }),
      (key) => this.valid(key),
      (key, limit) =>
        this.#db.request({ op: "outline", key, limit }).catch(() => {
          throw unavailable();
        }),
      (key) =>
        this.#db.request({ op: "structure", key }).catch(() => {
          throw unavailable();
        }),
    );
  }
  /** Members of one container in a valid pinned snapshot. Main checks each before delivery. */
  async collection(key: SnapshotKey, host: string) {
    if (!this.valid(key)) throw unavailable();
    const result = await this.#db.request({ op: "collection", key, host }).catch(() => {
      throw unavailable();
    });
    if (
      !this.valid(key) ||
      !sameSnapshot(result.source.key, key) ||
      result.host !== host ||
      result.records.some(
        (r) =>
          !sameSnapshot(r.reference, key) ||
          r.reference.blockId !== host ||
          r.reference.unit === "block" ||
          r.reference.presence === "removed",
      )
    )
      throw unavailable();
    return result;
  }
  async resolves(reference: DurableReference) {
    if (!this.valid(reference)) return false;
    const result = await this.#db.request({ op: "resolve", reference });
    return result.status === "resolved" && this.valid(reference);
  }
  close() {
    return this.#db.close();
  }
}
