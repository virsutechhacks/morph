import { z } from "zod";
import { tabIdSchema } from "./browser.js";
import { captureRegionSchema, reconciliationLimits } from "./capture.js";
import {
  captureIdSchema,
  coverageSchema,
  evidenceIdSchema,
  graphBlockSchema,
  identityConfidenceSchema,
  pageGraphSchema,
  pageTypeSchema,
  sourceReferenceSchema,
  typedValueSchema,
} from "./page-graph.js";

const count = z.int().nonnegative();
const namespace = { sessionId: z.uuid(), snapshotId: z.uuid() };
export const snapshotKeySchema = z.strictObject({
  ...namespace,
  tabId: tabIdSchema,
  pageInstanceId: z.int().positive(),
  navigationEpoch: count,
  captureRevision: z.int().positive(),
  captureId: captureIdSchema,
});
export type SnapshotKey = z.infer<typeof snapshotKeySchema>;
export function sameSnapshot(a: SnapshotKey, b: SnapshotKey): boolean {
  return (
    a.sessionId === b.sessionId &&
    a.snapshotId === b.snapshotId &&
    a.tabId === b.tabId &&
    a.pageInstanceId === b.pageInstanceId &&
    a.navigationEpoch === b.navigationEpoch &&
    a.captureId === b.captureId &&
    a.captureRevision === b.captureRevision
  );
}
export const durableReferenceSchema = sourceReferenceSchema.extend(namespace);
export type DurableReference = z.infer<typeof durableReferenceSchema>;
export const snapshotInfoSchema = z.strictObject({
  key: snapshotKeySchema,
  title: z.string().max(2000),
  url: z.string().max(8192),
  capturedAt: z.iso.datetime(),
  pageType: pageTypeSchema,
  coverage: coverageSchema,
  retention: z.enum(["session", "saved"]),
  units: count,
  history: count,
  truncatedHistory: count,
});
export type SnapshotInfo = z.infer<typeof snapshotInfoSchema>;
const fieldSchema = z.strictObject({
  columns: z.array(z.string().nullable()).max(64).optional(),
  label: z.string().nullable(),
  labelSource: z.enum(["markup", "class-name", "generated"]).nullable(),
  text: z.string().nullable(),
  value: typedValueSchema.nullable(),
  url: z.string().nullable(),
});
export const evidenceSchema = z.strictObject({
  table: z
    .strictObject({ caption: z.string().nullable(), rowLabel: z.string().nullable() })
    .optional(),
  reference: durableReferenceSchema,
  previousEvidenceId: evidenceIdSchema.nullable(),
  lastSeenRevision: count,
  confidence: identityConfidenceSchema,
  kind: z.enum(graphBlockSchema.options.map((option) => option.shape.kind.value)),
  region: captureRegionSchema,
  order: count,
  headings: z.array(z.string()),
  text: z.string(),
  fields: z.array(fieldSchema).max(64),
  instructionLike: z.boolean(),
});
export type Evidence = z.infer<typeof evidenceSchema>;
const hitSchema = evidenceSchema.extend({ lexical: count, headingMatches: count });
export type SearchHit = z.infer<typeof hitSchema>;
export const searchResultSchema = z.strictObject({
  source: snapshotInfoSchema,
  hits: z.array(hitSchema).max(80),
  limited: z.boolean(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;
/** Members of one dataset or table in a pinned snapshot, in document order (P10, AD-46). */
export const maxCollectionRecords = 100;
export const collectionRecordsSchema = z.strictObject({
  source: snapshotInfoSchema,
  host: evidenceIdSchema,
  records: z.array(evidenceSchema).max(maxCollectionRecords),
  limited: z.boolean(),
});
export type CollectionRecords = z.infer<typeof collectionRecordsSchema>;
const objective = z.string().trim().min(1).max(1000);
export const contextRequestSchema = z
  .strictObject({
    objective,
    sources: z.array(snapshotKeySchema).min(1).max(reconciliationLimits.maxRetainedGraphs),
  })
  .refine(
    ({ sources }) =>
      new Set(sources.map((s) => s.tabId)).size === sources.length &&
      sources.every((s) => s.sessionId === sources[0]?.sessionId),
  );
export type ContextRequest = z.infer<typeof contextRequestSchema>;
export const contextPackSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    mode: z.enum(["single", "multi"]),
    scopeFingerprint: z.string().length(64),
    requestId: z.string().length(64),
    objective,
    trust: z.literal("untrusted-web-content"),
    sources: z.array(snapshotInfoSchema).min(1).max(8),
    records: z.array(hitSchema.extend({ rank: count, score: z.number().finite() })).max(640),
    excluded: z.array(
      z.strictObject({
        tabId: tabIdSchema,
        notRetrieved: count,
        duplicates: count,
        budget: count,
        searchLimited: z.boolean(),
      }),
    ),
    limitations: z.array(
      z.enum([
        "partial-capture",
        "missing-values",
        "mixed-units",
        "mixed-currencies",
        "potential-conflict",
        "previously-observed",
        "ambiguous-identity",
        "no-match",
        "history-truncated",
      ]),
    ),
    truncated: z.boolean(),
    estimatedTokens: count,
    budget: z.union([z.literal(12000), z.literal(24000)]),
  })
  .refine(
    (p) =>
      p.budget === (p.sources.length === 1 ? 12000 : 24000) &&
      p.estimatedTokens <= p.budget &&
      p.mode === (p.sources.length === 1 ? "single" : "multi") &&
      p.records.every((r) => p.sources.some((s) => sameSnapshot(s.key, r.reference))),
  );
export type ContextPack = z.infer<typeof contextPackSchema>;
export const databaseStatusSchema = z.strictObject({
  sqlite: z.string(),
  schemaVersion: z.int().positive(),
  fts5: z.literal(true),
  snapshots: z.array(snapshotInfoSchema).max(8),
  writeMs: z.number().nonnegative(),
});
export type DatabaseStatus = z.infer<typeof databaseStatusSchema>;
export const inspectionSchema = z.strictObject({
  pack: contextPackSchema,
  search: z.array(searchResultSchema).max(8),
  searchMs: z.number().nonnegative(),
  assemblyMs: z.number().nonnegative(),
});
export type Inspection = z.infer<typeof inspectionSchema>;

export const databaseRequestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("status") }),
  z.strictObject({ op: z.literal("write"), key: snapshotKeySchema, graph: pageGraphSchema }),
  z.strictObject({ op: z.literal("forget"), tabId: tabIdSchema, sessionId: z.uuid() }),
  z.strictObject({ op: z.literal("delete"), key: snapshotKeySchema }),
  z.strictObject({ op: z.literal("retain"), key: snapshotKeySchema }),
  z.strictObject({ op: z.literal("resolve"), reference: durableReferenceSchema }),
  z.strictObject({ op: z.literal("search"), key: snapshotKeySchema, objective }),
  // Read-only and bounded. Neither accepts a query, a path or anything outside one pinned snapshot.
  z.strictObject({ op: z.literal("collection"), key: snapshotKeySchema, host: evidenceIdSchema }),
  z.strictObject({
    op: z.literal("outline"),
    key: snapshotKeySchema,
    limit: z.int().min(1).max(24),
  }),
  z.strictObject({ op: z.literal("close") }),
]);
export type DatabaseRequest = z.infer<typeof databaseRequestSchema>;
export const databaseReplySchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("status"), value: databaseStatusSchema }),
  z.strictObject({ op: z.literal("write"), value: snapshotInfoSchema }),
  z.strictObject({ op: z.literal("search"), value: searchResultSchema }),
  z.strictObject({ op: z.literal("outline"), value: searchResultSchema }),
  z.strictObject({ op: z.literal("collection"), value: collectionRecordsSchema }),
  z.strictObject({
    op: z.literal("resolve"),
    value: z.discriminatedUnion("status", [
      z.strictObject({ status: z.enum(["resolved", "stale"]), evidence: evidenceSchema }),
      z.strictObject({ status: z.enum(["deleted", "unavailable"]) }),
    ]),
  }),
  z.strictObject({ op: z.enum(["forget", "delete", "retain", "close"]), value: z.null() }),
  z.strictObject({
    op: z.literal("error"),
    value: z.enum(["invalid", "unavailable", "stale", "capacity", "failed", "ineligible"]),
  }),
]);
export type DatabaseReply = z.infer<typeof databaseReplySchema>;
