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
  /** Packaged benchmark ledger root (AD-49), validated by main. Ignored in development. */
  benchmarkLedger?: string | undefined;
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
  benchmarkLedger,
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

  // Development spends only recorded benchmark claims. AD-50 authorizes the P14 ledger; earlier
  // phase flags no longer enable dispatch. A packaged build given an operator benchmark ledger
  // spends that same restart-safe ledger. Only these authorized benchmarks retain rejected plans,
  // in a restricted ignored file. Other packaged builds keep one in-memory allowance per API
  // session, shared by Morph and workspaces, and never retain responses.
  // AD-51 supersedes AD-50: development dispatch spends only the six P14D claims.
  // AD-53 supersedes AD-51: development dispatch spends only the 22 P14F claims.
  // AD-54 supersedes AD-53: development dispatch spends only the nine correction claims.
  // AD-55 supersedes AD-54: development dispatch spends only the seven rerun claims.
  // AD-57 supersedes AD-55: development dispatch spends only the eight P14G claims.
  // AD-59 supersedes AD-57: development dispatch spends only the eight P14H claims.
  const paused = !!devEnvFile && config.MORPH_P14H_AUTHORIZED !== "yes";
  const generationPaused = paused;
  const workspacePaused = paused;
  const ledger = devEnvFile ? dirname(devEnvFile) : benchmarkLedger;
  if (!paused) {
    const budget = ledger ? new Budget(join(ledger, ".p14h-budget"), "p14h") : new SessionBudget();
    const rejections = ledger ? planningLog(join(ledger, ".planning-diagnostics")) : undefined;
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
        accounting: ledger ? "ledger" : "session",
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
