import { randomUUID } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { urlEligibility } from "@morph/capture-engine";
import {
  type DatabaseReply,
  type DatabaseRequest,
  databaseReplySchema,
  databaseRequestSchema,
  type SnapshotInfo,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import { hasSensitiveParams, redactSecrets } from "@morph/page-graph";
import { SnapshotDatabase } from "./sqlite.js";

const port = parentPort;
if (
  !port ||
  typeof workerData.directory !== "string" ||
  !isAbsolute(workerData.directory) ||
  typeof workerData.allowLoopback !== "boolean"
)
  throw new Error("Invalid database worker configuration");
const directory: string = workerData.directory;
const allowLoopback: boolean = workerData.allowLoopback;
const probe = new SnapshotDatabase();
const status = probe.probe();
probe.db.close();
type Entry = { store: SnapshotDatabase; info: SnapshotInfo };
const live = new Map<string, Entry[]>();
const deleted = new Set<string>();
let writeMs = 0;
const group = (key: Pick<SnapshotKey, "sessionId" | "tabId">) => `${key.sessionId}/${key.tabId}`;
const filename = (key: SnapshotKey) => join(directory, `${key.sessionId}-${key.snapshotId}.sqlite`);
function markDeleted(path: string) {
  deleted.add(path);
  const oldest = deleted.values().next().value;
  if (deleted.size > 512 && oldest) deleted.delete(oldest);
}
function discard(entry: Entry) {
  entry.store.db.close();
  if (entry.info.retention === "saved") return;
  markDeleted(filename(entry.info.key));
}
function safeContent(value: unknown): boolean {
  if (typeof value === "string") {
    if (
      redactSecrets(value).count ||
      /\b(?:set-cookie|cookie|authorization)\s*:\s*\S+/i.test(value)
    )
      return false;
    for (const token of value.match(/https?:\/\/[^\s"'<>]+/gi) ?? []) {
      let url: URL;
      try {
        url = new URL(token);
      } catch {
        continue;
      }
      if (
        url.username ||
        url.password ||
        hasSensitiveParams(url) ||
        hasSensitiveParams(new URL(`https://fragment.invalid/?${url.hash.slice(1)}`))
      )
        return false;
    }
  }
  return !value || typeof value !== "object" || Object.values(value).every(safeContent);
}
function write(request: Extract<DatabaseRequest, { op: "write" }>): DatabaseReply {
  const started = performance.now();
  const { graph, key } = request;
  if (
    urlEligibility(graph.source.url, { allowLoopback }).length ||
    [401, 407].includes(graph.source.httpStatus ?? 0) ||
    !safeContent(graph)
  )
    return { op: "error", value: "ineligible" };
  const id = group(key);
  const existing = live.get(id) ?? [];
  const current = existing[0]?.info.key;
  if (
    current &&
    (key.captureRevision <= current.captureRevision ||
      current.pageInstanceId !== key.pageInstanceId ||
      current.navigationEpoch !== key.navigationEpoch)
  )
    return { op: "error", value: "stale" };
  if (!current && live.size >= 8) return { op: "error", value: "capacity" };
  if (
    existsSync(filename(key)) ||
    deleted.has(filename(key)) ||
    [...live.values()]
      .flat()
      .some(
        (e) => e.info.key.snapshotId === key.snapshotId && e.info.key.sessionId === key.sessionId,
      )
  )
    return { op: "error", value: "invalid" };
  const store = new SnapshotDatabase();
  try {
    const info = store.write(key, graph);
    live.set(id, [{ store, info }, ...existing.slice(0, 1)]);
    if (existing[1]) discard(existing[1]);
    writeMs = performance.now() - started;
    return { op: "write", value: info };
  } catch (error) {
    store.db.close();
    throw error;
  }
}
function execute(request: DatabaseRequest): DatabaseReply {
  const { op } = request;
  switch (op) {
    case "status":
      return {
        op,
        value: {
          ...status,
          writeMs,
          snapshots: [...live.values()].flatMap((rows) => (rows[0] ? [rows[0].info] : [])),
        },
      };
    case "close":
      for (const entries of live.values()) for (const entry of entries) discard(entry);
      live.clear();
      return { op, value: null };
    case "write":
      return write(request);
    case "forget": {
      const id = group(request);
      for (const entry of live.get(id) ?? []) discard(entry);
      live.delete(id);
      return { op, value: null };
    }
  }
  const key = request.op === "resolve" ? request.reference : request.key;
  const path = filename(key);
  const entries = live.get(group(key)) ?? [];
  const active = entries.find((entry) => sameSnapshot(entry.info.key, key));
  let saved: SnapshotDatabase | undefined;
  try {
    let entry = active;
    if (!active && existsSync(path)) {
      if (statSync(path).size > 32 * 1024 * 1024) return { op: "error", value: "capacity" };
      saved = new SnapshotDatabase(readFileSync(path));
      const info = saved.info();
      if (sameSnapshot(info.key, key))
        entry = { store: saved, info: { ...info, retention: "saved" } };
    }
    if (!entry) {
      if (op === "resolve")
        return { op, value: { status: deleted.has(path) ? "deleted" : "unavailable" } };
      return { op: "error", value: "unavailable" };
    }
    const { store, info } = entry;
    switch (request.op) {
      case "retain": {
        if (!active || urlEligibility(info.url, { allowLoopback: false }).length)
          return { op: "error", value: "ineligible" };
        if (info.retention !== "saved") {
          mkdirSync(directory, { recursive: true, mode: 0o700 });
          const temp = join(directory, `.${randomUUID()}.tmp`);
          try {
            writeFileSync(temp, store.db.serialize(), { mode: 0o600, flag: "wx", flush: true });
            linkSync(temp, path);
            info.retention = "saved";
          } finally {
            if (existsSync(temp)) unlinkSync(temp);
          }
        }
        return { op: "retain", value: null };
      }
      case "delete": {
        if (info.retention === "saved") unlinkSync(path);
        if (active) {
          if (active === entries[0]) {
            for (const old of entries.splice(1)) discard(old);
          }
          entries.splice(entries.indexOf(active), 1);
          if (!entries.length) live.delete(group(key));
          active.info.retention = "session";
          discard(active);
        } else {
          markDeleted(path);
        }
        return { op: "delete", value: null };
      }
      case "search":
        return { op: "search", value: store.search(info, request.objective) };
      case "collection":
        return { op: "collection", value: store.collection(info, request.host) };
      case "outline":
        return { op: "outline", value: store.outline(info, request.limit) };
      case "structure":
        return { op: "structure", value: store.structure(info) };
      case "resolve": {
        const evidence = store.resolve(request.reference);
        if (!evidence) return { op: "resolve", value: { status: "unavailable" } };
        return {
          op: "resolve",
          value: { status: entry === entries[0] ? "resolved" : "stale", evidence },
        };
      }
    }
    throw new Error("Unknown operation");
  } finally {
    saved?.db.close();
  }
}
port.on("message", (message: unknown) => {
  try {
    const parsed = databaseRequestSchema.safeParse(message);
    if (!parsed.success) {
      port.postMessage({ op: "error", value: "invalid" });
      return;
    }
    const response = execute(parsed.data);
    port.postMessage(databaseReplySchema.parse(response));
    if (parsed.data.op === "close") port.close();
  } catch (error) {
    port.postMessage({ op: "error", value: error instanceof RangeError ? "capacity" : "failed" });
  }
});
