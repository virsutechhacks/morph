import { z } from "zod";
import { tabIdSchema } from "./browser.js";
import { captureRegionSchema, reconciliationLimits } from "./capture.js";
import { requirementSchema } from "./objective.js";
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
/**
 * Source media carried by image evidence (P14D). Every value is what the page provided; the
 * image itself is never stored. Only main resolves `src`, and only for a registered asset.
 */
export const evidenceMediaSchema = z.strictObject({
  src: z.string().max(2048),
  width: count,
  height: count,
  naturalWidth: count,
  naturalHeight: count,
  alt: z.string().max(2000).nullable(),
  caption: z.string().max(2000).nullable(),
  href: z.string().max(2048).nullable(),
  credit: z.string().max(2000).nullable(),
});
export type EvidenceMedia = z.infer<typeof evidenceMediaSchema>;
export const evidenceSchema = z.strictObject({
  media: evidenceMediaSchema.optional(),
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
/**
 * Pack schema version 2 (P14D). `estimatedTokens` counts one token per UTF-8 byte of the
 * model-visible view (see `modelView`), the bytes that can actually reach a model, instead of the
 * whole local pack whose durable references never leave the device. The 12,000 and 24,000 budgets
 * are unchanged. `localBytes` bounds the complete local pack for transport to the managed API.
 */
export const packLimits = {
  single: 12000,
  multi: 24000,
  localSingle: 98304,
  localMulti: 196608,
} as const;
/**
 * Authenticated loopback request limits for packs (P14D): the local pack ceiling plus room for
 * the request envelope and collection summaries.
 */
export const packRequestLimits = {
  analysis: packLimits.localMulti + 16384,
  morph: packLimits.localSingle + 12288,
  workspace: packLimits.localMulti + 16384,
} as const;
/** Evidence aliases run from e1 to e99, so a pack holds at most 96 records. */
export const maxPackRecords = 96;
export const contextPackSchema = z
  .strictObject({
    schemaVersion: z.literal(2),
    mode: z.enum(["single", "multi"]),
    scopeFingerprint: z.string().length(64),
    requestId: z.string().length(64),
    objective,
    trust: z.literal("untrusted-web-content"),
    sources: z.array(snapshotInfoSchema).min(1).max(8),
    records: z
      .array(hitSchema.extend({ rank: count, score: z.number().finite() }))
      .max(maxPackRecords),
    /** The objective's requirements and how many selected records match each (P14D). */
    requirements: z
      .array(requirementSchema.extend({ matched: count }))
      .max(5)
      .optional(),
    /** Top-level section titles per source, in document order (P14D). */
    sections: z
      .array(z.array(z.string().max(80)).max(16))
      .max(8)
      .optional(),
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
        "requirement-unmatched",
      ]),
    ),
    truncated: z.boolean(),
    estimatedTokens: count,
    localBytes: count,
    budget: z.union([z.literal(12000), z.literal(24000)]),
  })
  .refine(
    (p) =>
      p.budget === (p.sources.length === 1 ? packLimits.single : packLimits.multi) &&
      p.estimatedTokens <= p.budget &&
      p.localBytes <= (p.sources.length === 1 ? packLimits.localSingle : packLimits.localMulti) &&
      p.mode === (p.sources.length === 1 ? "single" : "multi") &&
      (p.sections?.length ?? p.sources.length) === p.sources.length &&
      p.records.every((r) => p.sources.some((s) => sameSnapshot(s.key, r.reference))),
  );
export type ContextPack = z.infer<typeof contextPackSchema>;
type PackRecord = ContextPack["records"][number];

/**
 * Media metadata a model may see for image evidence. The address is never included. Alt text and
 * caption already form the record's own text, so they are not repeated here.
 */
export function mediaView(media: EvidenceMedia | undefined, headings: readonly string[]) {
  if (!media) return undefined;
  const width = media.naturalWidth || media.width;
  const height = media.naturalHeight || media.height;
  return {
    section: headings.at(-1),
    shape:
      width && height
        ? width > height * 1.25
          ? "wide"
          : height > width * 1.25
            ? "tall"
            : "square"
        : undefined,
    credit: media.credit ?? undefined,
  };
}
// Placeholders stand in for aliases the projection assigns, so the estimate is never smaller.
function recordView(r: PackRecord) {
  return {
    id: "e00",
    source: 0,
    collection: "c0",
    kind: r.kind,
    headings: r.headings.length ? r.headings : undefined,
    table: r.table,
    confidence: r.confidence === "strong" ? undefined : r.confidence,
    presence: r.reference.presence === "present" ? undefined : r.reference.presence,
    instructionLike: r.instructionLike || undefined,
    media: r.media ? { id: "m00", ...mediaView(r.media, r.headings) } : undefined,
    ...(r.fields.length
      ? {
          fields: r.fields.map((f) => ({
            id: "e00.00",
            label: f.label ?? undefined,
            generated: f.labelSource === "generated" || undefined,
            columns: f.columns,
            text: f.text,
            type: f.value?.type,
            unit: f.value?.unit ?? undefined,
            currency: f.value?.currency ?? undefined,
            qualifier: f.value?.qualifier ?? undefined,
          })),
        }
      : { text: r.text }),
  };
}
/**
 * Everything of a pack that a model can receive: objective, requirement text, per-source
 * metadata, section titles, evidence content and disclosures. Durable references, ranks, hashes,
 * URLs and timings stay local. Its byte size is the pack's `estimatedTokens`.
 */
export function modelView(pack: Omit<ContextPack, "estimatedTokens" | "localBytes">) {
  return {
    trust: pack.trust,
    objective: pack.objective,
    requirements: pack.requirements?.map(({ id, text, matched }) => ({ id, text, matched })),
    sources: pack.sources.map((s, i) => ({
      id: i + 1,
      host: s.url.slice(0, 256),
      capturedAt: s.capturedAt,
      pageType: s.pageType,
      coverage: s.coverage.status,
      reasons: s.coverage.reasons,
      unsupported: s.coverage.unsupported,
      omitted: pack.excluded[i] ? { ...pack.excluded[i], tabId: undefined } : undefined,
      sections: pack.sections?.[i],
    })),
    records: pack.records.map(recordView),
    limitations: pack.limitations,
    truncated: pack.truncated,
  };
}
/** UTF-8 byte length without platform APIs (contracts run in every process). */
export function utf8Bytes(text: string) {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}
/** Model-visible bytes of one record, as it appears inside the view's record list. */
export const modelRecordCost = (record: PackRecord) =>
  utf8Bytes(JSON.stringify(recordView(record)));
/** One estimated token per UTF-8 byte of the model-visible view. */
export const modelCost = (pack: Omit<ContextPack, "estimatedTokens" | "localBytes">) =>
  utf8Bytes(JSON.stringify(modelView(pack)));
/** Bytes of the complete serialized local pack. */
export const localCost = (pack: ContextPack) => utf8Bytes(JSON.stringify(pack));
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
  // Headings and image evidence of one pinned snapshot in document order (P14D).
  z.strictObject({ op: z.literal("structure"), key: snapshotKeySchema }),
  z.strictObject({ op: z.literal("close") }),
]);
export type DatabaseRequest = z.infer<typeof databaseRequestSchema>;
export const databaseReplySchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("status"), value: databaseStatusSchema }),
  z.strictObject({ op: z.literal("write"), value: snapshotInfoSchema }),
  z.strictObject({ op: z.literal("search"), value: searchResultSchema }),
  z.strictObject({ op: z.literal("outline"), value: searchResultSchema }),
  z.strictObject({ op: z.literal("structure"), value: searchResultSchema }),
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
