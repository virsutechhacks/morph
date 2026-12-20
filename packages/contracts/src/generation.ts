import { z } from "zod";
import {
  analysisInputSchema,
  analysisMetricsSchema,
  semanticPlanSchema,
  tokenUsageSchema,
} from "./analysis.js";
import { tabIdSchema } from "./browser.js";
import {
  type ContextPack,
  contextPackSchema,
  contextRequestSchema,
  evidenceSchema,
  maxCollectionRecords,
  sameSnapshot,
  snapshotKeySchema,
} from "./context.js";
import { analysisModelSchema, generationModelSchema } from "./env.js";
import { morphErrorPayloadSchema } from "./errors.js";
import { evidenceIdSchema } from "./page-graph.js";

/**
 * Identifier-only labels a rejected program may report (P14F). The validator and the frame
 * contract share this list, so a new rule can never produce a detail its frames refuse.
 */
export const parserDetailLabels = [
  "root",
  "no-evidence",
  "query-target",
  "length",
  "control",
  "character",
  "address",
  "instruction",
  "secret",
  "sample-scope",
  "negation",
  "planner-entity",
  "number",
] as const;
export type ParserDetailLabel = (typeof parserDetailLabels)[number];
/**
 * A fixed label, library component names such as "Stack>Step" or "Cards>empty", a component and
 * prop such as "Ranking.order", or a label at a component prop such as "length@Topic.summary".
 */
export function isParserDetail(value: string) {
  const [label, where] = value.includes("@") ? value.split("@", 2) : [null, value];
  if (label !== null && !(parserDetailLabels as readonly string[]).includes(label)) return false;
  if (where === undefined) return false;
  return (
    (label === null && (parserDetailLabels as readonly string[]).includes(where)) ||
    /^[A-Z][A-Za-z]{0,31}(?:>(?:[A-Z][A-Za-z]{0,31}|empty)|\.[a-z][A-Za-z]{0,31})?$/.test(where)
  );
}
export const libraryVersion = "morph-v6";
export const maxProgram = 16384;
export const evidenceAlias = z.string().regex(/^e[1-9]\d?(?:\.(?:0|[1-9]\d?))?$/);
/** A whole dataset or table of one pinned snapshot. Only list-like components accept it. */
export const collectionAlias = z.string().regex(/^c[1-8]$/);
/** One renderer-held member of a collection. Never written by a model. */
export const memberAlias = z.string().regex(/^c[1-8]:(?:[1-9]\d?|100)$/);
export const itemAlias = z.union([evidenceAlias, memberAlias]);
export const maxCollections = 8;
/** What the model may learn about a collection: its source, container and size. No content. */
export const collectionSummarySchema = z.strictObject({
  alias: collectionAlias,
  source: z.int().min(1).max(8),
  host: evidenceIdSchema,
  available: z.int().min(1).max(maxCollectionRecords),
  /** The capture stopped before the end of the collection (P14F corrections). */
  limited: z.boolean().optional(),
});
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;
/** Records the renderer may show for a collection. They stay local and are not sent to a model. */
export const localCollectionSchema = z.strictObject({
  alias: collectionAlias,
  key: snapshotKeySchema,
  host: evidenceIdSchema,
  records: z.array(evidenceSchema).min(1).max(maxCollectionRecords),
  limited: z.boolean(),
});
export type LocalCollection = z.infer<typeof localCollectionSchema>;
const pinnedCollection = (pack: ContextPack, c: CollectionSummary) => {
  const source = pack.sources[c.source - 1];
  const members = pack.records.filter(
    (r) =>
      r.reference.blockId === c.host &&
      r.reference.unit !== "block" &&
      !!source &&
      sameSnapshot(source.key, r.reference),
  );
  return !!source && members.length > 0 && members.length <= c.available;
};
/** Aliases are c1..cn in order, one per container, each anchored by a member in the pack. */
export function collectionsMatch(pack: ContextPack, collections: readonly CollectionSummary[]) {
  return (
    collections.every((c, i) => c.alias === `c${i + 1}` && pinnedCollection(pack, c)) &&
    new Set(collections.map((c) => `${c.source}/${c.host}`)).size === collections.length
  );
}
export function localCollectionsMatch(
  pack: ContextPack,
  summaries: readonly CollectionSummary[],
  local: readonly LocalCollection[],
) {
  return (
    collectionsMatch(pack, summaries) &&
    local.length === summaries.length &&
    local.every((c, i) => {
      const summary = summaries[i];
      const source = summary && pack.sources[summary.source - 1];
      return (
        !!source &&
        c.alias === summary.alias &&
        c.host === summary.host &&
        c.records.length === summary.available &&
        sameSnapshot(c.key, source.key) &&
        c.records.every(
          (r) =>
            sameSnapshot(r.reference, c.key) &&
            r.reference.blockId === c.host &&
            r.reference.unit !== "block" &&
            r.reference.presence !== "removed",
        )
      );
    })
  );
}
const count = z.int().nonnegative();
const generationId = z.uuid();
const document = { tabId: tabIdSchema, pageInstanceId: count, navigationEpoch: count };
const action = { ...document, generationId, eventId: z.uuid(), captureRevision: count.positive() };
export const morphCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...document, type: z.literal("view"), mode: z.enum(["original", "morph"]) }),
  z.strictObject({
    ...document,
    type: z.literal("start"),
    generationId,
    objective: contextRequestSchema.shape.objective,
    consent: z.literal(true),
    /**
     * P14F: the renderer started Morph without an objective of the person's own; main replaces the
     * placeholder with one suited to the captured page's type (`automaticObjective`).
     */
    automatic: z.boolean().optional(),
  }),
  z.strictObject({ ...document, type: z.literal("cancel"), generationId }),
  z.strictObject({ ...action, type: z.literal("load") }),
  z.strictObject({
    ...action,
    type: z.literal("open"),
    alias: itemAlias,
    destination: z.enum(["source", "target"]),
  }),
]);
export type MorphCommand = z.infer<typeof morphCommandSchema>;
const collections = z.array(collectionSummarySchema).max(maxCollections);
export const generationInputSchema = analysisInputSchema
  .extend({ collections })
  .refine(
    (v) =>
      v.pack.mode === "single" &&
      v.pack.records.length > 0 &&
      collectionsMatch(v.pack, v.collections),
  );
export type GenerationInput = z.infer<typeof generationInputSchema>;
/** A workspace combines one to four explicitly selected sources (AD-46). */
export const maxWorkspaceSources = 4;
export const workspaceInputSchema = analysisInputSchema
  .extend({ collections })
  .refine(
    (v) =>
      v.pack.sources.length <= maxWorkspaceSources &&
      v.pack.records.length > 0 &&
      collectionsMatch(v.pack, v.collections),
  );
export type WorkspaceInput = z.infer<typeof workspaceInputSchema>;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const operation = {
  generationId,
  key: snapshotKeySchema,
  requestId: digest,
  scopeFingerprint: digest,
  sequence: count.positive(),
  library: z.literal(libraryVersion),
};
// Only finite metadata crosses the boundary. No opaque SDK errors, text, URLs or headers.
export const finishReasonSchema = z.enum([
  "stop",
  "length",
  "content_filter",
  "tool_calls",
  "function_call",
  "error",
  "safety",
  "max_tokens",
  "other",
]);
export const providerCodeSchema = z.union([
  z.int().min(100).max(599),
  z.enum([
    "promotion_blocked",
    "ERR_FREE_MODEL_LIMIT",
    "org_inactive",
    "org_blocked",
    "enrollment_incomplete",
    "insufficient_balance",
    "ERR_BILLING_THRESHOLD_EXCEEDED",
    "billing_error",
    "limit_exceeded",
    "ERR_QUOTA_EXCEEDED",
    "authentication_error",
    "invalid_api_key",
    "permission_error",
    "invalid_request_error",
    "api_error",
    "rate_limit_exceeded",
    "server_error",
    "other",
  ]),
]);
export const gatewayAttemptSchema = z.strictObject({
  stage: z.enum(["analysis", "generation"]),
  requested: z.union([analysisModelSchema, generationModelSchema]),
  returned: z.union([analysisModelSchema, generationModelSchema, z.literal("other")]).nullable(),
  status: z.int().min(100).max(599).nullable(),
  providerCode: providerCodeSchema.nullable(),
  finish: finishReasonSchema.nullable(),
  interimChoices: count,
  chunks: count,
  characters: count,
  maxTokens: count,
  promptBytes: count,
  firstContentMs: z.number().nonnegative().nullable(),
  durationMs: z.number().nonnegative(),
  termination: z.enum([
    "pending",
    "stop",
    "truncated",
    "provider-finish",
    "provider-error",
    "no-finish",
    "transport",
    "timeout",
    "cancelled",
    "invalid-response",
    "parser",
    "output-limit",
  ]),
  previewErrors: count,
  /** Identifier-only detail of a structure or text rejection: component names or a rule label (P14F). */
  parserDetail: z.string().refine(isParserDetail).nullable().optional(),
  parserError: z
    .enum([
      "syntax",
      "empty",
      "message-envelope",
      "fence",
      "character",
      "delimiter",
      "identifier",
      "expression",
      "round-trip",
      "argument",
      "duplicate",
      "section-label",
      "lang-core",
      "structure",
      "evidence",
      "numeric",
      "limit",
      "reference",
      "component",
      "semantic",
      "text",
      "number",
      "media",
    ])
    .nullable(),
  usage: tokenUsageSchema.nullable(),
});
export type GatewayAttempt = z.infer<typeof gatewayAttemptSchema>;
const diagnostics = z.array(gatewayAttemptSchema).max(3).optional();

const stats = z.strictObject({
  analysis: analysisMetricsSchema,
  model: generationModelSchema,
  usage: tokenUsageSchema.nullable(),
  consumed: count.max(32),
  durationMs: z.number().nonnegative(),
});
/**
 * AD-51 benchmark: a candidate generation model run on the same validated plan, messages,
 * library and media registry as the primary. Its program is validated like any other; a failed
 * or invalid candidate never affects the primary result.
 */
export const benchmarkSchema = z.strictObject({
  model: generationModelSchema,
  program: z.string().min(1).max(maxProgram).nullable(),
  usage: tokenUsageSchema.nullable(),
  consumed: count.max(32),
  durationMs: z.number().nonnegative(),
  diagnostics: z.array(gatewayAttemptSchema).max(1),
  error: morphErrorPayloadSchema.shape.code.nullable(),
});
export type Benchmark = z.infer<typeof benchmarkSchema>;
export const generationFrameSchema = z.discriminatedUnion("state", [
  z.strictObject({ ...operation, state: z.literal("analyzing") }),
  z.strictObject({ ...operation, state: z.literal("review"), plan: semanticPlanSchema }),
  z.strictObject({ ...operation, state: z.literal("repair") }),
  z.strictObject({
    ...operation,
    state: z.literal("streaming"),
    program: z.string().min(1).max(maxProgram),
  }),
  z.strictObject({
    ...operation,
    state: z.literal("completed"),
    program: z.string().min(1).max(maxProgram),
    metrics: stats,
    diagnostics,
    benchmark: benchmarkSchema.optional(),
  }),
  z.strictObject({
    ...operation,
    state: z.enum(["failed", "cancelled"]),
    error: morphErrorPayloadSchema,
    diagnostics,
  }),
]);
export const approvalSchema = z.strictObject({ ...operation, state: z.enum(["review", "repair"]) });
export type GenerationFrame = z.infer<typeof generationFrameSchema>;
export const morphEventSchema = z.strictObject({
  ...document,
  generationId,
  sequence: count.positive(),
  captureRevision: count,
  state: z.enum([
    "capturing",
    "analyzing",
    "generating",
    "streaming",
    "completed",
    "cancelled",
    "failed",
    "stale",
    "loading",
  ]),
  message: z.string().max(2000),
  /** Started by Auto Morph for an allowed origin rather than by a direct request. */
  automatic: z.boolean().optional(),
  /** The completed result was reused from this session without a Gateway request. */
  reused: z.boolean().optional(),
  program: z.string().max(maxProgram).optional(),
  pack: contextPackSchema.optional(),
  collections: z.array(localCollectionSchema).max(maxCollections).optional(),
  intent: semanticPlanSchema.shape.intent.optional(),
  metrics: stats.optional(),
  diagnostics,
  benchmark: benchmarkSchema.optional(),
  library: z.literal(libraryVersion),
});
export type MorphEvent = z.infer<typeof morphEventSchema>;
export const generationStatsSchema = stats;
export const gatewayDiagnosticsSchema = diagnostics;
