import { z } from "zod";
import {
  contextPackSchema,
  contextRequestSchema,
  durableReferenceSchema,
  snapshotInfoSchema,
} from "./context.js";
import { analysisModelSchema } from "./env.js";
import { morphErrorPayloadSchema } from "./errors.js";
import { mediaAlias } from "./media.js";
import { requirementId } from "./objective.js";
import { pageTypeSchema } from "./page-graph.js";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const count = z.int().nonnegative();
const alias = z.string().regex(/^e[1-9][0-9]{0,2}(?:\.[0-9]{1,2})?$/);
const refs = z.array(alias).min(1).max(32);

// The model may select captured values and suggest organization. No free text or executable fields.
export const intentDraftSchema = z.strictObject({
  pageKind: pageTypeSchema,
  presentation: z.enum(["overview", "comparison", "exploration", "detail", "sequence", "research"]),
  groups: z
    .array(
      z.strictObject({
        // Cross-source roles (AD-46): shared and conflict span two or more sources, distinct
        // stays within one, complementary adds one source's evidence to another's.
        role: z.enum([
          "topic",
          "entity",
          "metric",
          "context",
          "qualification",
          "detail",
          "shared",
          "distinct",
          "complementary",
          "conflict",
        ]),
        evidence: refs,
      }),
    )
    .min(1)
    .max(12),
  interactions: z.array(z.enum(["filter", "sort", "select", "inspect-source"])).max(4),
  relationships: z
    .array(
      z.strictObject({
        intent: z.enum(["compare", "group", "order", "inspect-together"]),
        left: alias,
        right: alias,
      }),
    )
    .max(24),
  uncertainty: z
    .array(z.enum(["incomplete", "ambiguous", "conflicting", "missing", "unknown"]))
    .max(5),
  unsupported: z
    .array(
      z.enum(["missing-evidence", "external-data", "write", "navigation", "calculation", "other"]),
    )
    .max(6),
  // Plan v2 (semantic-v3, P14D). Optional, so v1 drafts remain valid. Every value is an enum or a
  // supplied identifier: still no free text.
  /** The experience pattern that best serves the objective and the information structure. */
  pattern: z
    .enum([
      "explainer",
      "process",
      "collection",
      "issues",
      "research",
      "news",
      "comparison",
      "reference",
      "profile",
    ])
    .optional(),
  /**
   * What the user is trying to do, read from the objective rather than the page (semantic-v4,
   * P14G): understand, follow a process, compare, prioritize, investigate, plan, or look up.
   * The same page can serve different tasks, and the interface follows the task.
   */
  task: z
    .enum(["understand", "follow", "compare", "prioritize", "investigate", "plan", "look-up"])
    .optional(),
  /** The evidence that answers the objective most directly, most important first. */
  primary: z.array(alias).max(8).optional(),
  /** Evidence describing ordered stages or steps, in their order. */
  stages: z.array(alias).max(8).optional(),
  /** Registered source images that illustrate the objective, most useful first. */
  media: z.array(mediaAlias).max(8).optional(),
  /** How the evidence covers each supplied objective requirement. */
  coverage: z
    .array(
      z.strictObject({
        requirement: requirementId,
        status: z.enum(["supported", "partial", "unsupported"]),
        // The same bound as group evidence: on record-dense pages a requirement is answered by
        // many field aliases, and every cited id is still grounded (P14F).
        evidence: z.array(alias).max(32),
      }),
    )
    .max(5)
    .optional(),
});
export type IntentDraft = z.infer<typeof intentDraftSchema>;

export const semanticPlanSchema = z.strictObject({
  version: z.union([z.literal(1), z.literal(2)]),
  promptVersion: z.enum(["semantic-v2", "semantic-v3", "semantic-v4"]),
  generationId: z.uuid(),
  requestId: digest,
  scopeFingerprint: digest,
  objective: contextRequestSchema.shape.objective,
  sources: z.array(snapshotInfoSchema).min(1).max(8),
  truncated: z.boolean(),
  limitations: contextPackSchema.shape.limitations,
  excluded: contextPackSchema.shape.excluded,
  intent: intentDraftSchema,
  bindings: z
    .array(
      z.strictObject({
        alias,
        reference: durableReferenceSchema,
        field: count.max(63).nullable(),
      }),
    )
    .min(1)
    .max(384),
});
export type SemanticPlan = z.infer<typeof semanticPlanSchema>;

export const analysisRequestSchema = z.strictObject({
  generationId: z.uuid(),
  requestId: digest,
  consent: z.literal(true),
  context: contextRequestSchema,
});
export type AnalysisRequest = z.infer<typeof analysisRequestSchema>;
export const analysisInputSchema = z.strictObject({
  generationId: z.uuid(),
  consent: z.literal(true),
  pack: contextPackSchema,
});
export type AnalysisInput = z.infer<typeof analysisInputSchema>;
export const tokenUsageSchema = z.strictObject({ prompt: count, completion: count, total: count });
export type TokenUsage = z.infer<typeof tokenUsageSchema>;
export const analysisMetricsSchema = z.strictObject({
  model: analysisModelSchema,
  cache: z.enum(["miss", "hit", "coalesced"]),
  evidence: z.enum(["unchecked", "invalid", "verified"]),
  attempts: count.max(2),
  consumed: count.max(32),
  durationMs: z.number().nonnegative(),
  estimated: z.strictObject({ evidence: count, overhead: count, output: count }).nullable(),
  usage: z.array(tokenUsageSchema).max(2),
});
export type AnalysisMetrics = z.infer<typeof analysisMetricsSchema>;
const identity = { generationId: z.uuid(), requestId: digest };
export const analysisEventSchema = z.discriminatedUnion("state", [
  z.strictObject({
    ...identity,
    state: z.enum(["queued", "analyzing", "validating"]),
    metrics: analysisMetricsSchema.nullable(),
  }),
  z.strictObject({
    ...identity,
    state: z.literal("completed"),
    metrics: analysisMetricsSchema,
    plan: semanticPlanSchema,
  }),
  z.strictObject({
    ...identity,
    state: z.enum(["cancelled", "stale", "failed"]),
    metrics: analysisMetricsSchema.nullable(),
    error: morphErrorPayloadSchema,
  }),
]);
export type AnalysisEvent = z.infer<typeof analysisEventSchema>;

// A repair needs a fresh main-process eligibility check over the same immutable scope.
export const repairCheckSchema = z.strictObject({ ...identity, check: z.literal("repair") });
export const analysisFrameSchema = z.union([analysisEventSchema, repairCheckSchema]);
