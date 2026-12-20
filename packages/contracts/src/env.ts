import { z } from "zod";

export const analysisModelSchema = z.enum([
  "google/gemini-3.6-flash-free",
  "google/gemini-4-hydrogen-free",
]);
export type AnalysisModel = z.infer<typeof analysisModelSchema>;

export const generationModelSchema = z.enum([
  "google/gemini-4-hydrogen-free",
  "google/gemini-4-neon-free",
]);
export type GenerationModel = z.infer<typeof generationModelSchema>;

/** Backend-only environment. A model name alone never authorizes dispatch. */
function backendSchema() {
  return z.strictObject({
    THESYS_API_KEY: z.string().trim().min(1).optional(),
    MORPH_ANALYSIS_MODEL: analysisModelSchema,
    MORPH_GENERATION_MODEL: generationModelSchema,
    MORPH_P9_AUTHORIZED: z.literal("yes").optional(),
    MORPH_P10_AUTHORIZED: z.literal("yes").optional(),
    /** AD-47: development dispatch for Morph and workspaces spends only P12 claims. */
    MORPH_P12_AUTHORIZED: z.literal("yes").optional(),
    /** AD-48: the final P12 workspace verification spends only P12 verification claims. */
    MORPH_P12V_AUTHORIZED: z.literal("yes").optional(),
    MORPH_P14_AUTHORIZED: z.literal("yes").optional(),
    /** AD-51: Phase 14D development dispatch, scoped to the invoking process. */
    MORPH_P14D_AUTHORIZED: z.literal("yes").optional(),
    /** AD-53: process-scoped P14F authorization and fixed generation model. */
    MORPH_P14F_AUTHORIZED: z.literal("yes").optional(),
    MORPH_P14F_GENERATION_MODEL: generationModelSchema.optional(),
    /** AD-54: process-scoped authorization of the nine Phase 14F correction claims. */
    MORPH_P14FC_AUTHORIZED: z.literal("yes").optional(),
    /** AD-55: process-scoped authorization of the seven correction rerun claims. */
    MORPH_P14FR_AUTHORIZED: z.literal("yes").optional(),
    /** AD-57: process-scoped authorization of the eight Phase 14G live verification claims. */
    MORPH_P14G_AUTHORIZED: z.literal("yes").optional(),
    /** AD-59: process-scoped authorization of the eight Phase 14H live acceptance claims. */
    MORPH_P14H_AUTHORIZED: z.literal("yes").optional(),
    /** AD-51: process-scoped generation model for P14D, never persisted beside a key. */
    MORPH_P14D_GENERATION_MODEL: generationModelSchema.optional(),
    /** AD-51: a second free generation model benchmarked on the same validated plan. */
    MORPH_P14D_CANDIDATE: generationModelSchema.optional(),
    /** AD-49: Phase 13 development dispatch spends only P13 claims. */
    MORPH_P13_AUTHORIZED: z.literal("yes").optional(),
    MORPH_P8_AUTHORIZED: z.literal("yes").optional(),
    MORPH_P8_VERIFIED_FREE_MODEL: analysisModelSchema.optional(),
  });
}
// Keep the backend-only schema (including credential field names) out of the static export.
export const apiEnvironmentSchema = /* @__PURE__ */ backendSchema();
export type ApiEnvironment = z.infer<typeof apiEnvironmentSchema>;

export const secretEnvironmentKeys = ["THESYS_API_KEY"] as const;
