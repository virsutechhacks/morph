import { z } from "zod";

/** Backend-only environment (apps/api). Validated at startup; values are never logged. */
export const apiEnvironmentSchema = z.object({
  THESYS_API_KEY: z.string().min(1).optional(),
  MORPH_ANALYSIS_MODEL: z
    .string()
    .regex(/^[a-z0-9-]+\/[A-Za-z0-9.:_-]+$/, "expected {provider}/{model}"),
  MORPH_GENERATION_MODEL: z
    .string()
    .regex(/^[a-z0-9-]+\/[A-Za-z0-9.:_-]+$/, "expected {provider}/{model}"),
});
export type ApiEnvironment = z.infer<typeof apiEnvironmentSchema>;

/** Names of environment keys that are secret; used for redaction. */
export const secretEnvironmentKeys = ["THESYS_API_KEY"] as const;
