import { z } from "zod";
import {
  analysisInputSchema,
  analysisMetricsSchema,
  semanticPlanSchema,
  tokenUsageSchema,
} from "./analysis.js";
import { tabIdSchema } from "./browser.js";
import { contextPackSchema, contextRequestSchema, snapshotKeySchema } from "./context.js";
import { analysisModelSchema, generationModelSchema } from "./env.js";
import { morphErrorPayloadSchema } from "./errors.js";

export const libraryVersion = "morph-v1";
export const maxProgram = 16384;
export const evidenceAlias = z.string().regex(/^e[1-9]\d?(?:\.(?:0|[1-9]\d?))?$/);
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
  }),
  z.strictObject({ ...document, type: z.literal("cancel"), generationId }),
  z.strictObject({ ...action, type: z.literal("load") }),
  z.strictObject({
    ...action,
    type: z.literal("open"),
    alias: evidenceAlias,
    destination: z.enum(["source", "target"]),
  }),
]);
export type MorphCommand = z.infer<typeof morphCommandSchema>;
export const generationInputSchema = analysisInputSchema.refine(
  (v) => v.pack.mode === "single" && v.pack.records.length > 0,
);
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
  consumed: count.max(12),
  durationMs: z.number().nonnegative(),
});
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
  program: z.string().max(maxProgram).optional(),
  pack: contextPackSchema.optional(),
  intent: semanticPlanSchema.shape.intent.optional(),
  metrics: stats.optional(),
  diagnostics,
  library: z.literal(libraryVersion),
});
export type MorphEvent = z.infer<typeof morphEventSchema>;
