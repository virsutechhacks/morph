import { Worker } from "node:worker_threads";
import { type DatabaseReply, type DatabaseRequest, databaseReplySchema } from "@morph/contracts";

type Operation = Exclude<DatabaseRequest["op"], "close">;
type Value<O extends Operation> = O extends "forget" | "delete" | "retain"
  ? null
  : Extract<DatabaseReply, { op: O }>["value"];
type Pending = {
  request: DatabaseRequest;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  cancelled: boolean;
  cleanup: () => void;
};

/** One message in flight. A crashed or timed-out worker never replays a write.
 * Its queue fails together and the next request starts a fresh session store. */
export class DatabaseClient {
  #worker: Worker | null = null;
  #queue: Pending[] = [];
  #active: Pending | null = null;
  #timer: NodeJS.Timeout | undefined;
  #closed = false;
  constructor(private readonly options: { directory: string; allowLoopback: boolean }) {}
  request<R extends Exclude<DatabaseRequest, { op: "close" }>>(
    request: R,
    signal?: AbortSignal,
  ): Promise<Value<R["op"]>> {
    return this.#send(request, signal) as Promise<Value<R["op"]>>;
  }
  #send(request: DatabaseRequest, signal?: AbortSignal): Promise<unknown> {
    if (this.#closed) return Promise.reject(new Error("Database closed"));
    if (signal?.aborted) return Promise.reject(new Error("Database request cancelled"));
    if (this.#queue.length >= 24 && request.op !== "close")
      return Promise.reject(new Error("Database queue capacity"));
    return new Promise((resolve, reject) => {
      const cancel = () => {
        job.cancelled = true;
        reject(new Error("Database request cancelled"));
      };
      const job: Pending = {
        request,
        resolve,
        reject,
        cancelled: false,
        cleanup: () => signal?.removeEventListener("abort", cancel),
      };
      signal?.addEventListener("abort", cancel, { once: true });
      this.#queue.push(job);
      this.#pump();
    });
  }
  #pump() {
    if (this.#active) return;
    const job = this.#queue.shift();
    if (!job) return;
    if (job.cancelled) {
      job.cleanup();
      this.#pump();
      return;
    }
    this.#active = job;
    try {
      if (!this.#worker) {
        const worker = new Worker(new URL("../dist/worker.js", import.meta.url), {
          workerData: this.options,
        });
        this.#worker = worker;
        worker.on("error", () => {
          if (worker === this.#worker) void this.restart();
        });
        worker.on("exit", () => {
          if (worker === this.#worker) void this.restart();
        });
        worker.on("message", (data: unknown) => {
          if (worker !== this.#worker) return;
          const active = this.#active;
          const result = databaseReplySchema.safeParse(data);
          if (
            !active ||
            !result.success ||
            (result.data.op !== "error" && result.data.op !== active.request.op)
          ) {
            void this.restart();
            return;
          }
          clearTimeout(this.#timer);
          this.#active = null;
          active.cleanup();
          if (result.data.op === "error") active.reject(new Error(`Database ${result.data.value}`));
          else active.resolve(result.data.value);
          this.#pump();
        });
      }
      this.#timer = setTimeout(() => void this.restart(), 10000);
      // A dispatched mutation may commit. Its caller must receive the real outcome.
      if (
        !["search", "resolve", "status", "collection", "outline", "structure"].includes(
          job.request.op,
        )
      )
        job.cleanup();
      this.#worker.postMessage(job.request);
    } catch {
      void this.restart();
    }
  }
  async restart() {
    const worker = this.#worker;
    this.#worker = null;
    clearTimeout(this.#timer);
    for (const job of [this.#active, ...this.#queue]) {
      job?.cleanup();
      job?.reject(new Error("Database unavailable"));
    }
    this.#active = null;
    this.#queue = [];
    await worker?.terminate();
  }
  async close() {
    if (this.#closed) return;
    const closing = this.#worker ? this.#send({ op: "close" }) : Promise.resolve();
    this.#closed = true;
    try {
      await closing;
    } finally {
      await this.restart();
    }
  }
}
