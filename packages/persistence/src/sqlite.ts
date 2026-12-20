import { createRequire } from "node:module";
import {
  type CollectionRecords,
  type DurableReference,
  evidenceSchema,
  maxCollectionRecords,
  type PageGraph,
  type SearchResult,
  type SnapshotInfo,
  type SnapshotKey,
  snapshotInfoSchema,
} from "@morph/contracts";
import { countBlocks, projectEvidence } from "@morph/page-graph";

// The approved N-API package ships no declarations. Keep its surface private and
// parse database values at the boundary instead of exporting an untyped handle.
type Bind = string | number | null;
interface Statement {
  run(...params: Bind[]): void;
  get(...params: Bind[]): Record<string, unknown> | undefined;
  all(...params: Bind[]): Record<string, unknown>[];
}
interface Connection {
  prepare(sql: string): Statement;
  exec(sql: string): void;
  transaction<T>(fn: () => T): () => T;
  serialize(): Buffer;
  close(): void;
}
const Database: new (path: string | Buffer) => Connection = createRequire(import.meta.url)(
  "better-sqlite3",
);
const migrations = [
  `
CREATE TABLE migrations(version INTEGER PRIMARY KEY);
CREATE TABLE snapshot(id TEXT PRIMARY KEY, session TEXT NOT NULL, tab TEXT NOT NULL, page INTEGER NOT NULL,
 epoch INTEGER NOT NULL, revision INTEGER NOT NULL, capture TEXT NOT NULL, metadata TEXT NOT NULL);
CREATE TABLE evidence(
 rowid INTEGER PRIMARY KEY, snapshot TEXT NOT NULL REFERENCES snapshot(id) ON DELETE CASCADE,
 id TEXT NOT NULL UNIQUE, logical TEXT NOT NULL, version INTEGER NOT NULL,
 previous TEXT, host TEXT NOT NULL REFERENCES evidence(id), unit TEXT NOT NULL,
 kind TEXT NOT NULL, position INTEGER NOT NULL UNIQUE, data TEXT NOT NULL,
 UNIQUE(logical,version));
CREATE TABLE history(snapshot TEXT NOT NULL REFERENCES snapshot(id) ON DELETE CASCADE,
 id TEXT NOT NULL, logical TEXT NOT NULL, version INTEGER NOT NULL, previous TEXT, details TEXT NOT NULL,
 PRIMARY KEY(snapshot,id));
CREATE VIRTUAL TABLE content_search USING fts5(body,heading,tokenize='unicode61');
CREATE TRIGGER remove_search AFTER DELETE ON evidence BEGIN
 DELETE FROM content_search WHERE rowid=old.rowid;
END;
INSERT INTO migrations VALUES(1);
PRAGMA user_version=1;`,
  // A reappearing unit may be removed twice without ever changing version.
  `ALTER TABLE history RENAME TO history_v1;
CREATE TABLE history(snapshot TEXT NOT NULL REFERENCES snapshot(id) ON DELETE CASCADE,
 id TEXT NOT NULL, logical TEXT NOT NULL, version INTEGER NOT NULL, previous TEXT, details TEXT NOT NULL,
 superseded INTEGER NOT NULL, PRIMARY KEY(snapshot,id,superseded));
INSERT INTO history SELECT *,json_extract(details,'$.supersededAtRevision') FROM history_v1;
DROP TABLE history_v1;
INSERT INTO migrations VALUES(2);
PRAGMA user_version=2;`,
];

export class SnapshotDatabase {
  readonly db: Connection;
  constructor(bytes?: Buffer) {
    const db = new Database(bytes ?? ":memory:");
    this.db = db;
    try {
      db.exec(
        "PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF; PRAGMA max_page_count=8192;",
      );
      const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
      if (!Number.isInteger(version) || version < 0 || version > migrations.length)
        throw new Error("Unsupported schema");
      db.transaction(() => {
        for (const sql of migrations.slice(version)) db.exec(sql);
      })();
      if (db.prepare("SELECT max(version) AS v FROM migrations").get()?.v !== migrations.length)
        throw new Error("Invalid migration history");
    } catch (error) {
      db.close();
      throw error;
    }
  }
  probe() {
    const sqlite = String(this.db.prepare("SELECT sqlite_version() AS version").get()?.version);
    // Exercise tokenization and MATCH in a transaction on an empty, isolated database.
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO content_search(rowid,body) VALUES(1,?)").run("ftsprobe");
      if (
        !this.db
          .prepare("SELECT 1 FROM content_search WHERE content_search MATCH ?")
          .get("ftsprobe")
      )
        throw new Error("FTS5 unavailable");
      this.db.exec("DELETE FROM content_search");
    })();
    return { sqlite, schemaVersion: migrations.length, fts5: true as const };
  }
  info(): SnapshotInfo {
    return snapshotInfoSchema.parse(
      JSON.parse(String(this.db.prepare("SELECT metadata FROM snapshot").get()?.metadata)),
    );
  }
  write(key: SnapshotKey, graph: PageGraph): SnapshotInfo {
    const db = this.db;
    const counts = countBlocks(graph.blocks, graph.navigation.length, graph.sections.length);
    if (
      counts.blocks !== graph.coverage.counts.blocks ||
      counts.records !== graph.coverage.counts.records ||
      counts.tableRows !== graph.coverage.counts.tableRows
    )
      throw new Error("Incomplete graph");
    const info = snapshotInfoSchema.parse({
      key,
      title: graph.source.title,
      url: graph.source.url,
      capturedAt: graph.source.capturedAt,
      pageType: graph.pageType,
      coverage: graph.coverage,
      retention: "session",
      units: counts.blocks + counts.records + counts.tableRows,
      history: graph.historicalEvidence.length,
      truncatedHistory: graph.truncatedHistory,
    });
    return db.transaction(() => {
      db.prepare("INSERT INTO snapshot VALUES(?,?,?,?,?,?,?,?)").run(
        key.snapshotId,
        key.sessionId,
        key.tabId,
        key.pageInstanceId,
        key.navigationEpoch,
        key.captureRevision,
        key.captureId,
        JSON.stringify(info),
      );
      const insert = db.prepare("INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?,?,?,?)");
      const index = db.prepare("INSERT INTO content_search(rowid,body,heading) VALUES(?,?,?)");
      const history = db.prepare("INSERT INTO history VALUES(?,?,?,?,?,?,?)");
      let size = 0;
      for (const item of projectEvidence(graph, key)) {
        const evidence = evidenceSchema.parse(item);
        const ref = evidence.reference;
        const data = JSON.stringify(evidence);
        size += Buffer.byteLength(data);
        if (size > 16 * 1024 * 1024) throw new RangeError("Snapshot capacity");
        insert.run(
          item.order + 1,
          key.snapshotId,
          ref.evidenceId,
          ref.logicalId,
          ref.evidenceVersion,
          item.previousEvidenceId,
          ref.blockId,
          ref.unit,
          item.kind,
          item.order,
          data,
        );
        index.run(
          item.order + 1,
          item.text,
          [
            ...item.headings,
            item.table?.caption,
            item.table?.rowLabel,
            ...item.fields.map((f) => f.label),
          ].join(" "),
        );
      }
      for (const h of graph.historicalEvidence)
        history.run(
          key.snapshotId,
          h.evidenceId,
          h.logicalId,
          h.evidenceVersion,
          h.previousEvidenceId,
          JSON.stringify(h),
          h.supersededAtRevision,
        );
      if (db.prepare("SELECT count(*) AS n FROM content_search").get()?.n !== info.units)
        throw new Error("Incomplete index");
      return info;
    })();
  }
  resolve(ref: DurableReference) {
    const row = this.db
      .prepare("SELECT data FROM evidence WHERE id=? AND logical=? AND version=?")
      .get(ref.evidenceId, ref.logicalId, ref.evidenceVersion);
    if (!row) return null;
    const evidence = evidenceSchema.parse(JSON.parse(String(row.data)));
    return JSON.stringify(evidence.reference) === JSON.stringify(ref) ? evidence : null;
  }
  /** Rows or records of one container, in document order. Removed units are never stored. */
  collection(source: SnapshotInfo, host: string): CollectionRecords {
    const rows = this.db
      .prepare(
        "SELECT data FROM evidence WHERE host=? AND unit IN ('record','table-row') ORDER BY position LIMIT ?",
      )
      .all(host, maxCollectionRecords + 1);
    const records = rows
      .slice(0, maxCollectionRecords)
      .map((row) => evidenceSchema.parse(JSON.parse(String(row.data))));
    return { source, host, records, limited: rows.length > maxCollectionRecords };
  }
  /** Leading main-region content units in document order, for a source without lexical matches. */
  outline(source: SnapshotInfo, limit: number): SearchResult {
    const rows = this.db
      .prepare(
        "SELECT data FROM evidence WHERE unit='block' AND kind IN ('heading','paragraph','quote','list','code') ORDER BY position LIMIT 256",
      )
      .all();
    const hits: SearchResult["hits"] = [];
    for (const row of rows) {
      const evidence = evidenceSchema.parse(JSON.parse(String(row.data)));
      if (evidence.region !== "main" || !evidence.text.trim()) continue;
      hits.push({ ...evidence, lexical: 0, headingMatches: 0 });
      if (hits.length === limit) break;
    }
    return { source, hits, limited: false };
  }
  /**
   * Main-region structure in document order (P14D, P14F): headings for sections, images for the
   * media registry, and the leading code examples and collection records. Bounded to 40 headings,
   * 16 images, 8 code blocks and 16 records: the 80-hit result limit.
   */
  structure(source: SnapshotInfo): SearchResult {
    const rows = this.db
      .prepare(
        "SELECT data FROM evidence WHERE (unit='block' AND kind IN ('heading','image','code')) OR unit='record' ORDER BY position LIMIT 768",
      )
      .all();
    const hits: SearchResult["hits"] = [];
    let headings = 0,
      images = 0,
      code = 0;
    // P14F: records come from the page's primary collection only: the dataset with the most
    // records, preferring one whose records carry their own images (a film or product grid
    // rather than a filter panel or navigation links).
    const groups = new Map<string, ReturnType<typeof evidenceSchema.parse>[]>();
    const parsed = rows.map((row) => evidenceSchema.parse(JSON.parse(String(row.data))));
    for (const evidence of parsed)
      if (
        evidence.region === "main" &&
        evidence.reference.unit === "record" &&
        evidence.kind === "dataset"
      ) {
        const group = groups.get(evidence.reference.blockId) ?? [];
        group.push(evidence);
        groups.set(evidence.reference.blockId, group);
      }
    const weight = (g: ReturnType<typeof evidenceSchema.parse>[]) =>
      g.length + (g.some((e) => e.media) ? 8 : 0);
    const primary = [...groups.values()].sort((a, b) => weight(b) - weight(a))[0] ?? [];
    const chosen = new Set(primary.slice(0, 16));
    for (const evidence of parsed) {
      if (evidence.region !== "main") continue;
      if (evidence.kind === "heading" && evidence.text.trim() && headings < 40) headings++;
      else if (evidence.kind === "image" && evidence.media && images < 16) images++;
      // P14F: the leading examples of documentation, in page order.
      else if (evidence.kind === "code" && evidence.text.trim() && code < 8) code++;
      else if (!chosen.has(evidence)) continue;
      hits.push({ ...evidence, lexical: 0, headingMatches: 0 });
    }
    return { source, hits, limited: false };
  }
  search(source: SnapshotInfo, objective: string): SearchResult {
    const terms = [
      ...new Set(
        objective
          .normalize("NFC")
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu),
      ),
    ].slice(0, 24);
    const expression = terms.map((t) => `"${t.slice(0, 64)}"`).join(" OR ");
    const result: SearchResult = { source, hits: [], limited: false };
    if (!expression) return result;
    // BM25 statistics belong to this snapshot only. Never interpolate query syntax.
    const rows = this.db
      .prepare(`SELECT e.rowid, bm25(content_search,1,2) AS relevance,
 length(highlight(content_search,1,'+',''))-length(heading) AS matches
 FROM content_search JOIN evidence e ON e.rowid=content_search.rowid
 WHERE content_search MATCH ? ORDER BY relevance,e.position LIMIT ?`)
      .all(expression, 81);
    const get = this.db.prepare("SELECT data FROM evidence WHERE rowid=?");
    let bytes = 0;
    for (const row of rows) {
      const data = String(get.get(Number(row.rowid))?.data);
      bytes += Buffer.byteLength(data);
      if (bytes > 512 * 1024 || result.hits.length === 80) {
        result.limited = true;
        break;
      }
      result.hits.push({
        ...evidenceSchema.parse(JSON.parse(data)),
        lexical: Math.round(-Number(row.relevance) * 1e9),
        headingMatches: Number(row.matches),
      });
    }
    return result;
  }
}
