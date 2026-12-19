import {
  GenerationService,
  gateway,
  type PlanningRejection,
  SemanticService,
  streamingGateway,
} from "@morph/ai-orchestrator";
import {
  type ApiEnvironment,
  approvalSchema,
  type GenerationFrame,
  generationInputSchema,
  MorphError,
  packRequestLimits,
  workspaceInputSchema,
} from "@morph/contracts";
import type { FastifyInstance } from "fastify";
import type { GatewayCredential } from "./credential.js";

/** Packaged builds keep one in-memory allowance shared by Morph and workspaces. */
export class SessionBudget {
  consumed = 0;
  stopped = false;
  claim() {
    if (this.stopped || this.consumed >= 6)
      throw new MorphError({
        code: "gateway.budget_exhausted",
        message: "The benchmark has stopped or reached its limit.",
        source: "api",
        retryable: false,
      });
    return ++this.consumed;
  }
  stop() {
    this.stopped = true;
  }
}
export type Ledger = Pick<SessionBudget, "claim" | "stop" | "consumed">;
type Rejections = (record: PlanningRejection) => void;

/**
 * One service per key, so the in-memory analysis reuse survives between requests. A replaced or
 * removed key takes effect on the next request; a running request keeps its transport.
 */
function service(
  config: ApiEnvironment,
  budget: Ledger,
  credential: GatewayCredential,
  rejections?: Rejections,
) {
  let current: { key: string; service: GenerationService } | null = null;
  return () => {
    const key = credential.key;
    if (!key) return null;
    if (current?.key !== key)
      current = {
        key,
        service: new GenerationService(
          new SemanticService({
            budget,
            model: config.MORPH_ANALYSIS_MODEL,
            transport: gateway(key),
            ...(rejections ? { rejections } : {}),
          }),
          config.MORPH_GENERATION_MODEL,
          streamingGateway(key),
          budget,
          config.MORPH_P14D_CANDIDATE,
        ),
      };
    return current.service;
  };
}

// One review handshake and SSE writer per route. The main process approves each plan.
function route(
  app: FastifyInstance,
  path: string,
  bodyLimit: number,
  schema: typeof generationInputSchema | typeof workspaceInputSchema,
  services: () => GenerationService | null,
) {
  const approvals = new Map<string, () => void>();
  app.post(`${path}/approve`, { bodyLimit: 2048 }, async (request, reply) => {
    const parsed = approvalSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send();
    const confirm = approvals.get(JSON.stringify(parsed.data));
    if (!confirm) return reply.code(409).send();
    confirm();
    return reply.code(204).send();
  });
  app.post(path, { bodyLimit }, async (request, reply) => {
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send();
    const generation = services();
    if (!generation) return reply.code(503).send();
    const abort = new AbortController();
    reply.hijack();
    const stream = reply.raw;
    stream.once("close", () => abort.abort());
    stream.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    function send(frame: GenerationFrame) {
      if (abort.signal.aborted) return Promise.resolve();
      stream.write(`data: ${JSON.stringify(frame)}\n\n`);
      if (frame.state !== "review" && frame.state !== "repair") return Promise.resolve();
      const { generationId, key, requestId, scopeFingerprint, sequence, library, state } = frame;
      const id = JSON.stringify(
        approvalSchema.parse({
          generationId,
          key,
          requestId,
          scopeFingerprint,
          sequence,
          library,
          state,
        }),
      );
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => finish(false), 10000);
        const cancel = () => finish(false);
        function finish(ok: boolean) {
          clearTimeout(timer);
          approvals.delete(id);
          abort.signal.removeEventListener("abort", cancel);
          if (ok) resolve();
          else reject(new Error("Review expired"));
        }
        approvals.set(id, () => finish(true));
        abort.signal.addEventListener("abort", cancel, { once: true });
      });
    }
    try {
      await generation.run(parsed.data, abort.signal, send);
    } finally {
      stream.end();
    }
  });
}

/** Single-tab Morph: a 12k pack plus collection summaries. */
export function registerGeneration(
  app: FastifyInstance,
  config: ApiEnvironment,
  budget: Ledger,
  credential: GatewayCredential,
  rejections?: Rejections,
) {
  route(
    app,
    "/v1/morph",
    packRequestLimits.morph,
    generationInputSchema,
    service(config, budget, credential, rejections),
  );
}

/** Multi-source workspaces: a 24k pack plus collection summaries. */
export function registerWorkspace(
  app: FastifyInstance,
  config: ApiEnvironment,
  budget: Ledger,
  credential: GatewayCredential,
  rejections?: Rejections,
) {
  route(
    app,
    "/v1/workspace",
    packRequestLimits.workspace,
    workspaceInputSchema,
    service(config, budget, credential, rejections),
  );
}
