import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PageGraph, SnapshotKey } from "@morph/contracts";
import { buildPageGraph } from "@morph/page-graph";
import { afterEach, expect, test } from "vitest";
import * as persistence from "./index.js";

const sessionId = crypto.randomUUID();
function fixture(
  text = "orchid blooms",
  rev = 1,
  session = sessionId,
  tabId = "tab_abcdef",
  extra: unknown[] = [],
) {
  const source = {
    tabId,
    pageInstanceId: 1,
    navigationEpoch: 1,
    captureRevision: rev,
    capturedAt: "2026-12-19T00:00:00.000Z",
    httpStatus: 200,
  };
  const captureId = `cap_${String(rev).padStart(32, "0")}`;
  const key: SnapshotKey = {
    tabId,
    sessionId: session,
    snapshotId: crypto.randomUUID(),
    captureId,
    pageInstanceId: 1,
    navigationEpoch: 1,
    captureRevision: rev,
  };
  const graph: PageGraph = {
    ...buildPageGraph(
      {
        version: 1,
        url: "https://example.org/plants",
        title: "Plants",
        lang: "en",
        contentType: "text/html",
        meta: {
          description: null,
          siteName: null,
          type: null,
          author: null,
          published: null,
          modified: null,
          canonical: null,
        },
        signals: {
          visiblePasswordFields: 0,
          hiddenPasswordFields: 0,
          paymentFields: 0,
          oneTimeCodeFields: 0,
          signedIn: false,
          noAi: false,
        },
        withheld: false,
        blocks: [
          { kind: "heading", region: "main", anchor: null, level: 1, text: "Flowers", links: [] },
          { kind: "paragraph", region: "main", anchor: null, text, links: [] },
          ...(extra as never[]),
        ],
        navigation: [],
        stats: {
          elements: 2,
          hidden: 0,
          controls: 0,
          editable: 0,
          sensitiveFields: 0,
          footnoteMarkers: 0,
          decorativeImages: 0,
        },
        unsupported: { frames: 0, canvas: 0, video: 0, audio: 0, embeds: 0, graphics: 0 },
        limits: [],
        timing: { extractMs: 1 },
      },
      { source, captureId },
    ),
    timings: { budgetMs: 500, extractMs: 1, scriptMs: 2, buildMs: 3, totalMs: 5 },
  };
  return { op: "write" as const, key, graph };
}
const dirs: string[] = [];
const clients: persistence.DatabaseClient[] = [];
function client(dir = mkdtempSync(join(tmpdir(), "morph-db-"))) {
  dirs.push(dir);
  expect(persistence.DatabaseClient).toBeDefined();
  const db = new persistence.DatabaseClient({ directory: dir, allowLoopback: false });
  clients.push(db);
  return db;
}
afterEach(async () => {
  for (const db of clients.splice(0)) await db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
test("native worker migrates, isolates FTS statistics and rejects query operators", async () => {
  const db = client();
  expect(await db.request({ op: "status" })).toMatchObject({
    fts5: true,
    schemaVersion: 2,
    snapshots: [],
  });
  const a = fixture(),
    b = fixture("secretword orchid", 1, crypto.randomUUID());
  await db.request(a);
  const query = { op: "search" as const, key: a.key, objective: "orchid" };
  const first = await db.request(query);
  expect(first.hits).toHaveLength(1);
  expect(first.hits[0]).toMatchObject({ text: "orchid blooms", headings: ["Flowers"] });
  await db.request(b);
  expect(await db.request(query)).toEqual(first);
  expect(
    (
      await db.request({
        ...query,
        objective: '"* OR secretword NEAR(-1); DROP TABLE evidence; --',
      })
    ).hits,
  ).toEqual([]);
  expect((await db.request({ ...query, objective: "Flowers" })).hits).toHaveLength(2);
  await expect(db.request({ ...query, key: { ...a.key, tabId: "tab_ghijkl" } })).rejects.toThrow();
  expect(readdirSync(dirs[0])).toEqual([]);
});
test("a failed transaction cannot replace the current revision or leave searchable rows", async () => {
  const db = client(),
    a = fixture(),
    b = fixture("corrupted", 2);
  await db.request(a);
  b.graph.blocks[1].id = b.graph.blocks[0].id;
  await expect(db.request(b)).rejects.toThrow();
  expect((await db.request({ op: "status" })).snapshots.map((s) => s.key)).toEqual([a.key]);
  await expect(db.request({ op: "search", key: b.key, objective: "corrupted" })).rejects.toThrow();
  await expect(db.request(fixture("duplicate", 1))).rejects.toThrow(/stale/);
});
test("old citations stay exact through edit, forget, retention, restart and deletion", async () => {
  const db = client(),
    a = fixture();
  await db.request(a);
  const query = { op: "search" as const, key: a.key, objective: "orchid" };
  const reference = (await db.request(query)).hits[0].reference;
  const resolve = { op: "resolve" as const, reference };
  expect((await db.request(resolve)).status).toBe("resolved");
  await db.request({ op: "retain", key: a.key });
  await db.request(fixture("violet", 2));
  expect(await db.request(resolve)).toMatchObject({
    status: "stale",
    evidence: { text: "orchid blooms" },
  });
  expect(
    await db.request({ ...resolve, reference: { ...reference, evidenceVersion: 99 } }),
  ).toEqual({ status: "unavailable" });
  await db.request({ op: "forget", sessionId, tabId: a.key.tabId });
  expect((await db.request({ op: "status" })).snapshots).toHaveLength(0);
  await db.close();
  const files = readdirSync(dirs[0]);
  expect(files).toHaveLength(1);
  expect(readFileSync(join(dirs[0], files[0])).includes("violet")).toBe(false);
  const next = client(dirs[0]);
  expect(await next.request(resolve)).toMatchObject({
    status: "stale",
    evidence: { text: "orchid blooms" },
  });
  expect((await next.request(query)).hits).toHaveLength(1);
  await next.request({ op: "delete", key: a.key });
  expect(await next.request(resolve)).toEqual({ status: "deleted" });
  await expect(next.request(query)).rejects.toThrow();
  expect(readdirSync(dirs[0])).toHaveLength(0);
});
test("refuses private URLs, embedded secrets and mismatched captures", async () => {
  const db = client();
  for (const url of ["https://127.0.0.1/", "https://example.org/?token=x"]) {
    const a = fixture();
    a.graph.source.url = url;
    await expect(db.request(a)).rejects.toThrow(/ineligible/);
  }
  const b = fixture();
  b.graph.source.title = "Bearer abcdefghijklmnopqrstuvwxyz";
  await expect(db.request(b)).rejects.toThrow(/ineligible/);
  const c = fixture();
  c.key.captureRevision++;
  await expect(db.request(c)).rejects.toThrow();
  expect((await db.request({ op: "status" })).snapshots).toEqual([]);
});
test("bounds live history and removes ephemeral content on forget", async () => {
  const db = client(),
    a = fixture();
  await db.request(a);
  const reference = (await db.request({ op: "search", key: a.key, objective: "orchid" })).hits[0]
    .reference;
  await db.request(fixture("rose", 2));
  await db.request(fixture("violet", 3));
  expect(await db.request({ op: "resolve", reference })).toEqual({ status: "deleted" });
  await db.request({ op: "forget", sessionId, tabId: a.key.tabId });
  expect((await db.request({ op: "status" })).snapshots).toHaveLength(0);
  expect(readdirSync(dirs[0])).toHaveLength(0);
});

test("worker errors reject pending calls, restart cleanly and respect cancellation and close", async () => {
  const db = client();
  const abort = new AbortController();
  const cancelled = db.request({ op: "status" }, abort.signal);
  abort.abort();
  await expect(cancelled).rejects.toThrow(/cancel/);
  const pending = Array.from({ length: 40 }, () => db.request({ op: "status" }));
  const results = await Promise.allSettled(pending);
  expect(results.some((r) => r.status === "rejected" && /capacity/.test(r.reason.message))).toBe(
    true,
  );
  expect(results.some((r) => r.status === "fulfilled")).toBe(true);
  const task = db.request({ op: "status" });
  const rejected = expect(task).rejects.toThrow(/unavailable/);
  await db.restart();
  await rejected;
  expect((await db.request({ op: "status" })).fts5).toBe(true);
  await db.close();
  await expect(db.request({ op: "status" })).rejects.toThrow(/closed/);
});

test("deleting the latest snapshot never promotes a superseded revision", async () => {
  const db = client(),
    a = fixture(),
    b = fixture("later", 2);
  await db.request(a);
  await db.request(b);
  await db.request({ op: "delete", key: b.key });
  expect((await db.request({ op: "status" })).snapshots).toEqual([]);
});
test("a genuine worker startup exception is recoverable on the next request", async () => {
  const options = { directory: "relative", allowLoopback: false };
  const db = new persistence.DatabaseClient(options);
  clients.push(db);
  await expect(db.request({ op: "status" })).rejects.toThrow(/unavailable/);
  options.directory = mkdtempSync(join(tmpdir(), "morph-restart-"));
  dirs.push(options.directory);
  expect((await db.request({ op: "status" })).fts5).toBe(true);
});

test("removal, reappearance and another removal can share an immutable evidence ID", async () => {
  const db = client(),
    a = fixture("current", 4);
  const prior = fixture("disappeared").graph.blocks[1];
  if (!prior) throw new Error("Missing fixture block");
  a.graph.historicalEvidence = [2, 4].map((revision) => ({
    evidenceId: prior.id,
    logicalId: prior.logicalId,
    evidenceVersion: 1,
    previousEvidenceId: null,
    unit: "block",
    blockLogicalId: prior.logicalId,
    contentHash: prior.contentHash,
    captureId: `cap_${String(revision - 1).padStart(32, "0")}`,
    firstSeenRevision: 1,
    lastSeenRevision: revision - 1,
    supersededAtRevision: revision,
    reason: "removed",
    quote: "disappeared",
    url: null,
  }));
  expect((await db.request(a)).history).toBe(2);
  expect((await db.request({ op: "search", key: a.key, objective: "disappeared" })).hits).toEqual(
    [],
  );
});

test("a saved v1 database upgrades history atomically and rejects unknown versions", async () => {
  const { SnapshotDatabase } = await import("./sqlite.js");
  const seed = new SnapshotDatabase();
  const a = fixture();
  seed.write(a.key, a.graph);
  seed.db.exec(`DROP TABLE history;
 CREATE TABLE history(snapshot TEXT NOT NULL,id TEXT NOT NULL,logical TEXT NOT NULL,version INTEGER NOT NULL,previous TEXT,details TEXT NOT NULL,PRIMARY KEY(snapshot,id));
 DELETE FROM migrations WHERE version>1;
 PRAGMA user_version=1;`);
  seed.db
    .prepare("INSERT INTO history VALUES(?,?,?,?,?,?)")
    .run(a.key.snapshotId, "prior", "item", 1, null, JSON.stringify({ supersededAtRevision: 2 }));
  const upgraded = new SnapshotDatabase(seed.db.serialize());
  try {
    expect(upgraded.db.prepare("SELECT superseded FROM history").get()?.superseded).toBe(2);
    expect(upgraded.search(upgraded.info(), "orchid").hits).toHaveLength(1);
    upgraded.db.exec("PRAGMA user_version=999;");
    expect(() => new SnapshotDatabase(upgraded.db.serialize())).toThrow(/Unsupported schema/);
  } finally {
    seed.db.close();
    upgraded.db.close();
  }
});

test("only queued mutations are cancellable, dispatched retention reports its real outcome", async () => {
  const db = client(),
    a = fixture();
  await db.request(a);
  const abort = new AbortController();
  const saved = db.request({ op: "retain", key: a.key }, abort.signal);
  const queued = db.request({ op: "delete", key: a.key }, abort.signal);
  abort.abort();
  const results = await Promise.allSettled([saved, queued]);
  expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
  expect(readdirSync(dirs[0])).toHaveLength(1);
});

test("collections and outlines read bounded members of one pinned snapshot in document order", async () => {
  const db = client();
  const field = (path: string, text: string) => ({
    path,
    role: "text" as const,
    label: null,
    labelSource: null,
    text,
    href: null,
    datetime: null,
  });
  const a = fixture("orchid blooms", 1, sessionId, "tab_abcdef", [
    { kind: "paragraph", region: "navigation", anchor: null, text: "Menu text", links: [] },
    {
      kind: "records",
      region: "main",
      anchor: null,
      period: 1,
      signature: "li.item",
      truncated: 0,
      records: Array.from({ length: 120 }, (_, i) => ({
        key: `item-${i}`,
        fields: [field("0:span.name", `Plant ${i}`), field("0:span.size", `${i} cm`)],
      })),
    },
  ]);
  await db.request(a);
  const host = a.graph.blocks.find((b) => b.kind === "dataset")?.id;
  if (!host) throw new Error("Missing dataset");
  const members = await db.request({ op: "collection", key: a.key, host });
  expect(members.records).toHaveLength(100);
  expect(members.limited).toBe(true);
  expect(members.records.map((r) => r.fields[0]?.text).slice(0, 3)).toEqual([
    "Plant 0",
    "Plant 1",
    "Plant 2",
  ]);
  expect(members.records.every((r) => r.reference.blockId === host)).toBe(true);
  expect(members.records.every((r) => r.reference.snapshotId === a.key.snapshotId)).toBe(true);
  for (const record of members.records.slice(0, 2))
    expect((await db.request({ op: "resolve", reference: record.reference })).status).toBe(
      "resolved",
    );
  const outline = await db.request({ op: "outline", key: a.key, limit: 24 });
  expect(outline.hits.map((h) => h.text)).toEqual(["Flowers", "orchid blooms"]);
  expect(outline.hits.every((h) => h.lexical === 0 && h.region === "main")).toBe(true);
  expect(
    (
      await db.request({
        op: "collection",
        key: a.key,
        host: outline.hits[0]?.reference.evidenceId ?? host,
      })
    ).records,
  ).toEqual([]);
  await expect(
    db.request({ op: "collection", key: { ...a.key, snapshotId: crypto.randomUUID() }, host }),
  ).rejects.toThrow();
});

test("structure returns main headings and image evidence with media metadata, never unsafe sources", async () => {
  const db = client();
  const image = (src: string, region = "main", caption = "Leaf cross-section") => ({
    kind: "image",
    region,
    anchor: null,
    src,
    alt: null,
    caption,
    width: 320,
    height: 200,
    naturalWidth: 640,
    naturalHeight: 400,
    href: "https://example.org/files/leaf",
    credit: "Photo: Example",
  });
  const a = fixture("orchid blooms", 1, sessionId, "tab_abcdef", [
    { kind: "heading", region: "main", anchor: null, level: 2, text: "Anatomy", links: [] },
    image("https://upload.example.org/leaf.png"),
    image("https://upload.example.org/ad.png", "complementary", "Sponsored"),
    image("http://insecure.example.org/plain.png", "main", "Insecure"),
  ]);
  await db.request(a);
  const structure = await db.request({ op: "structure", key: a.key });
  expect(structure.hits.map((h) => h.kind)).toEqual(["heading", "heading", "image"]);
  const leaf = structure.hits.find((h) => h.kind === "image");
  expect(leaf?.media).toEqual({
    src: "https://upload.example.org/leaf.png",
    width: 320,
    height: 200,
    naturalWidth: 640,
    naturalHeight: 400,
    alt: null,
    caption: "Leaf cross-section",
    href: "https://example.org/files/leaf",
    credit: "Photo: Example",
  });
  expect(leaf?.headings).toEqual(["Flowers", "Anatomy"]);
  expect(structure.hits.every((h) => h.lexical === 0 && h.region === "main")).toBe(true);
  // Media survives exact resolution, so citations of an image stay verifiable.
  const resolved = await db.request({ op: "resolve", reference: leaf?.reference as never });
  expect(resolved.status === "resolved" && resolved.evidence.media?.src).toBe(
    "https://upload.example.org/leaf.png",
  );
  await expect(
    db.request({ op: "structure", key: { ...a.key, snapshotId: crypto.randomUUID() } }),
  ).rejects.toThrow();
});
