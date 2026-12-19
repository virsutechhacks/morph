import { z } from "zod";
import { semanticPlanSchema } from "./analysis.js";
import { tabIdSchema } from "./browser.js";
import { contextPackSchema, contextRequestSchema, snapshotKeySchema } from "./context.js";
import {
  gatewayDiagnosticsSchema,
  generationStatsSchema,
  itemAlias,
  libraryVersion,
  localCollectionSchema,
  maxCollections,
  maxProgram,
  maxWorkspaceSources,
} from "./generation.js";

/**
 * Multi-tab intelligence workspaces (P10, AD-46). A workspace is not a browser space: it binds
 * an objective to explicitly selected source documents and the snapshots pinned for one
 * generation. Main owns it. The renderer mirrors events and keeps only local view state.
 */
const count = z.int().nonnegative();
export const workspaceIdSchema = z.uuid();
export const workspaceTitleSchema = z.string().trim().min(1).max(80);
export const workspaceSourceRefSchema = z.strictObject({
  tabId: tabIdSchema,
  pageInstanceId: count.positive(),
  navigationEpoch: count,
});
export type WorkspaceSourceRef = z.infer<typeof workspaceSourceRefSchema>;
/**
 * pending: selected, not yet read. captured: pinned for this generation. excluded: not used,
 * with a reason. navigated, closed, updated: the pinned snapshot no longer matches the tab.
 */
export const workspaceSourceStatusSchema = z.enum([
  "pending",
  "capturing",
  "captured",
  "excluded",
  "navigated",
  "closed",
  "updated",
]);
export type WorkspaceSourceStatus = z.infer<typeof workspaceSourceStatusSchema>;
export const workspaceSourceSchema = workspaceSourceRefSchema.extend({
  title: z.string().max(1024),
  url: z.string().max(8192),
  status: workspaceSourceStatusSchema,
  reason: z.string().max(200).nullable(),
  key: snapshotKeySchema.nullable(),
  /** Records sent to the model for this source. */
  evidence: count,
  /** Records the renderer holds for this source, including collection members. */
  local: count,
});
export type WorkspaceSource = z.infer<typeof workspaceSourceSchema>;
/**
 * confirming: a selected source became unavailable while it was read. The workspace waits for an
 * explicit decision before it continues with fewer sources (AD-47).
 */
export const workspaceStateSchema = z.enum([
  "capturing",
  "confirming",
  "analyzing",
  "generating",
  "streaming",
  "completed",
  "cancelled",
  "failed",
  "stale",
]);
export type WorkspaceState = z.infer<typeof workspaceStateSchema>;
export const workspaceEventSchema = z.strictObject({
  workspaceId: workspaceIdSchema,
  generationId: z.uuid(),
  sequence: count.positive(),
  title: workspaceTitleSchema,
  objective: contextRequestSchema.shape.objective,
  state: workspaceStateSchema,
  message: z.string().max(2000),
  sources: z.array(workspaceSourceSchema).min(1).max(maxWorkspaceSources),
  program: z.string().max(maxProgram).optional(),
  pack: contextPackSchema.optional(),
  collections: z.array(localCollectionSchema).max(maxCollections).optional(),
  intent: semanticPlanSchema.shape.intent.optional(),
  metrics: generationStatsSchema.optional(),
  diagnostics: gatewayDiagnosticsSchema,
  library: z.literal(libraryVersion),
});
export type WorkspaceEvent = z.infer<typeof workspaceEventSchema>;
const generation = { workspaceId: workspaceIdSchema, generationId: z.uuid() };
export const workspaceCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...generation,
    type: z.literal("start"),
    title: workspaceTitleSchema,
    objective: contextRequestSchema.shape.objective,
    sources: z
      .array(workspaceSourceRefSchema)
      .min(1)
      .max(maxWorkspaceSources)
      .refine((s) => new Set(s.map((x) => x.tabId)).size === s.length),
    consent: z.literal(true),
  }),
  z.strictObject({ ...generation, type: z.literal("cancel") }),
  /** Continue with the sources that remain after one became unavailable. */
  z.strictObject({ ...generation, type: z.literal("continue") }),
  z.strictObject({
    ...generation,
    type: z.literal("open"),
    eventId: z.uuid(),
    alias: itemAlias,
    destination: z.enum(["source", "target"]),
  }),
  z.strictObject({ workspaceId: workspaceIdSchema, type: z.literal("close") }),
]);
export type WorkspaceCommand = z.infer<typeof workspaceCommandSchema>;
/** At most eight session workspaces. Nothing is written to disk. */
export const maxWorkspaces = 8;
