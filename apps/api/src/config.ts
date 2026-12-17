import { existsSync } from "node:fs";
import { type ApiEnvironment, apiEnvironmentSchema, MorphError } from "@morph/contracts";

/** Approved initial free-model candidates (AD-14); overridable via backend-only env (AD-12). */
export const defaultModels = {
  MORPH_ANALYSIS_MODEL: "google/gemini-3.6-flash-free",
  MORPH_GENERATION_MODEL: "google/gemini-4-hydrogen-free",
} as const;

export interface LoadConfigInput {
  env: NodeJS.ProcessEnv;
  /** Key from Electron safeStorage (packaged). Takes precedence over the env file. */
  gatewayKey?: string | undefined;
  devEnvFile?: string | undefined;
}

/** Validates the backend environment. Never logs or returns secret values in errors. */
export function loadConfig({ env, gatewayKey, devEnvFile }: LoadConfigInput): ApiEnvironment {
  if (devEnvFile && existsSync(devEnvFile)) process.loadEnvFile(devEnvFile);
  const parsed = apiEnvironmentSchema.safeParse({
    THESYS_API_KEY: gatewayKey ?? (env.THESYS_API_KEY || undefined),
    MORPH_ANALYSIS_MODEL: env.MORPH_ANALYSIS_MODEL || defaultModels.MORPH_ANALYSIS_MODEL,
    MORPH_GENERATION_MODEL: env.MORPH_GENERATION_MODEL || defaultModels.MORPH_GENERATION_MODEL,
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
  return parsed.data;
}
