import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { type ApiEnvironment, apiEnvironmentSchema, MorphError } from "@morph/contracts";

/**
 * Approved free models (AD-14), overridable via backend-only env (AD-12). AD-54 makes Neon the
 * default generation model; Hydrogen stays an explicit choice through MORPH_GENERATION_MODEL.
 * There is no automatic fallback between them.
 */
export const defaultModels = {
  MORPH_ANALYSIS_MODEL: "google/gemini-3.6-flash-free",
  MORPH_GENERATION_MODEL: "google/gemini-4-neon-free",
} as const;

export interface LoadConfigInput {
  env: NodeJS.ProcessEnv;
  /** Key from Electron safeStorage. A development env-file key takes precedence (AD-47). */
  gatewayKey?: string | undefined;
  devEnvFile?: string | undefined;
}

/** Validates the backend environment. Never logs or returns secret values in errors. */
export function loadConfig({ env, gatewayKey, devEnvFile }: LoadConfigInput): ApiEnvironment {
  // Read only the approved development file. Never export credentials to process.env.
  const local =
    devEnvFile && existsSync(devEnvFile) ? parseEnv(readFileSync(devEnvFile, "utf8")) : {};
  const values = devEnvFile ? local : env;
  const parsed = apiEnvironmentSchema.safeParse({
    MORPH_P12_AUTHORIZED: local.MORPH_P12_AUTHORIZED,
    MORPH_P12V_AUTHORIZED: local.MORPH_P12V_AUTHORIZED,
    // AD-50 is scoped to the invoking development process, never persisted with a key.
    MORPH_P14_AUTHORIZED: devEnvFile ? env.MORPH_P14_AUTHORIZED : undefined,
    // AD-51 authorization, model choice and benchmark candidate are process-scoped too.
    MORPH_P14D_AUTHORIZED: devEnvFile ? env.MORPH_P14D_AUTHORIZED : undefined,
    MORPH_P14D_GENERATION_MODEL:
      devEnvFile && env.MORPH_P14D_AUTHORIZED === "yes"
        ? env.MORPH_P14D_GENERATION_MODEL || undefined
        : undefined,
    MORPH_P14D_CANDIDATE:
      devEnvFile && env.MORPH_P14D_AUTHORIZED === "yes"
        ? env.MORPH_P14D_CANDIDATE || undefined
        : undefined,
    // AD-53 authorization and the fixed benchmark model are process-scoped as well.
    MORPH_P14F_AUTHORIZED: devEnvFile ? env.MORPH_P14F_AUTHORIZED : undefined,
    MORPH_P14FC_AUTHORIZED: devEnvFile ? env.MORPH_P14FC_AUTHORIZED : undefined,
    MORPH_P14FR_AUTHORIZED: devEnvFile ? env.MORPH_P14FR_AUTHORIZED : undefined,
    MORPH_P14G_AUTHORIZED: devEnvFile ? env.MORPH_P14G_AUTHORIZED : undefined,
    MORPH_P14H_AUTHORIZED: devEnvFile ? env.MORPH_P14H_AUTHORIZED : undefined,
    MORPH_P14F_GENERATION_MODEL:
      devEnvFile &&
      (env.MORPH_P14F_AUTHORIZED === "yes" ||
        env.MORPH_P14FC_AUTHORIZED === "yes" ||
        env.MORPH_P14FR_AUTHORIZED === "yes" ||
        env.MORPH_P14G_AUTHORIZED === "yes" ||
        env.MORPH_P14H_AUTHORIZED === "yes")
        ? env.MORPH_P14F_GENERATION_MODEL || undefined
        : undefined,
    MORPH_P13_AUTHORIZED: local.MORPH_P13_AUTHORIZED,
    MORPH_P10_AUTHORIZED: local.MORPH_P10_AUTHORIZED,
    MORPH_P9_AUTHORIZED: local.MORPH_P9_AUTHORIZED,
    MORPH_P8_AUTHORIZED: local.MORPH_P8_AUTHORIZED,
    MORPH_P8_VERIFIED_FREE_MODEL: local.MORPH_P8_VERIFIED_FREE_MODEL,
    THESYS_API_KEY: values.THESYS_API_KEY || gatewayKey || undefined,
    MORPH_ANALYSIS_MODEL: values.MORPH_ANALYSIS_MODEL || defaultModels.MORPH_ANALYSIS_MODEL,
    MORPH_GENERATION_MODEL: values.MORPH_GENERATION_MODEL || defaultModels.MORPH_GENERATION_MODEL,
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new MorphError({
      code: "config.invalid_environment",
      message: `Invalid API environment: ${fields}`,
      source: "api",
      retryable: false,
    });
  }
  const data = parsed.data;
  // A process-scoped P14D model replaces the configured generation model for this process only.
  if (data.MORPH_P14D_GENERATION_MODEL)
    data.MORPH_GENERATION_MODEL = data.MORPH_P14D_GENERATION_MODEL;
  if (data.MORPH_P14F_GENERATION_MODEL)
    data.MORPH_GENERATION_MODEL = data.MORPH_P14F_GENERATION_MODEL;
  if (data.MORPH_P14D_CANDIDATE === data.MORPH_GENERATION_MODEL) delete data.MORPH_P14D_CANDIDATE;
  return data;
}
