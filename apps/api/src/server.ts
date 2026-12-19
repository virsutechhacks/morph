import { timingSafeEqual } from "node:crypto";
import {
  type ApiEnvironment,
  type ApiHealth,
  apiHealthSchema,
  type MorphErrorPayload,
} from "@morph/contracts";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAnalysis } from "./analysis.js";
import { registerGeneration } from "./generation.js";

export const API_VERSION = "0.0.0";

export interface ServerOptions {
  sessionToken: string;
  config: ApiEnvironment;
  devEnvFile?: string | undefined;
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
export function buildServer({ sessionToken, config, devEnvFile }: ServerOptions): FastifyInstance {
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

  const generationPaused = !!devEnvFile && config.MORPH_P9_AUTHORIZED !== "yes";
  if (!generationPaused) registerGeneration(app, config, !!devEnvFile);
  if (devEnvFile) registerAnalysis(app, config, devEnvFile);

  app.get(
    "/v1/health",
    async (): Promise<ApiHealth> =>
      apiHealthSchema.parse({
        status: "ok",
        version: API_VERSION,
        generationPaused,
        gatewayCredential: config.THESYS_API_KEY ? "configured" : "missing",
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
