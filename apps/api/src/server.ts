import { timingSafeEqual } from "node:crypto";
import { dirname, join } from "node:path";
import { Budget } from "@morph/ai-orchestrator";
import {
  type ApiEnvironment,
  type ApiHealth,
  apiHealthSchema,
  type MorphErrorPayload,
} from "@morph/contracts";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAnalysis } from "./analysis.js";
import { GatewayCredential } from "./credential.js";
import { registerGeneration, registerWorkspace, SessionBudget } from "./generation.js";
import { planningLog } from "./planning-log.js";

export const API_VERSION = "0.0.0";

export interface ServerOptions {
  sessionToken: string;
  config: ApiEnvironment;
  devEnvFile?: string | undefined;
  /** Defaults to the configured key, treated as a secure-storage key. */
  credential?: GatewayCredential | undefined;
}

function tokenMatches(header: string | undefined, expected: string): boolean {
  const got = Buffer.from(header ?? "");
  const want = Buffer.from(`Bearer ${expected}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Builds the API server. Every route requires the per-session bearer token (AD-08).
 * Analysis routes exist only in the development utility process.
 */
export function buildServer({
  sessionToken,
  config,
  devEnvFile,
  credential = new GatewayCredential(undefined, config.THESYS_API_KEY),
}: ServerOptions): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 1_048_576, trustProxy: false });

  app.addHook("onRequest", async (request, reply) => {
    if (!tokenMatches(request.headers.authorization, sessionToken)) {
      const error: MorphErrorPayload = {
        code: "api.unauthorized",
        message: "Unauthorized",
        source: "api",
        retryable: false,
      };
      return reply.code(401).send({ ok: false, error });
    }
  });

  // Development spends only recorded benchmark claims. AD-48 authorizes the shared P12
  // verification ledger; the earlier P9, P10 and P12 flags no longer enable dispatch. Only that
  // authorized benchmark retains rejected plans, in a restricted ignored file. Packaged builds
  // keep one in-memory allowance per API session, shared by Morph and workspaces, and never
  // retain responses.
  const paused = !!devEnvFile && config.MORPH_P12V_AUTHORIZED !== "yes";
  const generationPaused = paused;
  const workspacePaused = paused;
  if (!paused) {
    const budget = devEnvFile
      ? new Budget(join(dirname(devEnvFile), ".p12v-budget"), "p12v")
      : new SessionBudget();
    const rejections = devEnvFile
      ? planningLog(join(dirname(devEnvFile), ".planning-diagnostics"))
      : undefined;
    registerGeneration(app, config, budget, credential, rejections);
    registerWorkspace(app, config, budget, credential, rejections);
  }
  if (devEnvFile) registerAnalysis(app, config, devEnvFile);

  app.get(
    "/v1/health",
    async (): Promise<ApiHealth> =>
      apiHealthSchema.parse({
        status: "ok",
        version: API_VERSION,
        generationPaused,
        workspacePaused,
        gatewayCredential: credential.key ? "configured" : "missing",
        credentialSource: credential.source,
        models: {
          analysis: config.MORPH_ANALYSIS_MODEL,
          generation: config.MORPH_GENERATION_MODEL,
        },
      }),
  );

  app.setNotFoundHandler((_request, reply) => {
    const error: MorphErrorPayload = {
      code: "api.invalid_request",
      message: "Not found",
      source: "api",
      retryable: false,
    };
    void reply.code(404).send({ ok: false, error });
  });

  return app;
}
