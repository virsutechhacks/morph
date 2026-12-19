import { dirname, join } from "node:path";
import {
  Budget,
  GenerationService,
  gateway,
  SemanticService,
  streamingGateway,
} from "@morph/ai-orchestrator";
import {
  type ApiEnvironment,
  approvalSchema,
  type GenerationFrame,
  generationInputSchema,
  MorphError,
  workspaceInputSchema,
} from "@morph/contracts";
import type { FastifyInstance } from "fastify";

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
type Ledger = Pick<SessionBudget, "claim" | "stop" | "consumed">;

function service(config: ApiEnvironment, budget: Ledger) {
  const key = config.THESYS_API_KEY;
  return key
    ? new GenerationService(
        new SemanticService({
          budget,
          model: config.MORPH_ANALYSIS_MODEL,
          transport: gateway(key),
        }),
        config.MORPH_GENERATION_MODEL,
        streamingGateway(key),
        budget,
      )
    : null;
}

// One review handshake and SSE writer per route. The main process approves each plan.
function route(
  app: FastifyInstance,
  path: string,
  bodyLimit: number,
  schema: typeof generationInputSchema | typeof workspaceInputSchema,
  generation: GenerationService | null,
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

/** Single-tab Morph (C29 ledger in development). A 12k pack plus collection summaries. */
export function registerGeneration(
  app: FastifyInstance,
  config: ApiEnvironment,
  devEnvFile: string | undefined,
  session: Ledger = new SessionBudget(),
) {
  const budget = devEnvFile ? new Budget(join(dirname(devEnvFile), ".p9-budget"), "p9") : session;
  route(app, "/v1/morph", 14500, generationInputSchema, service(config, budget));
}

/** Multi-source workspaces (AD-46 ledger in development). A 24k pack plus collection summaries. */
export function registerWorkspace(
  app: FastifyInstance,
  config: ApiEnvironment,
  devEnvFile: string | undefined,
  session: Ledger = new SessionBudget(),
) {
  const budget = devEnvFile ? new Budget(join(dirname(devEnvFile), ".p10-budget"), "p10") : session;
  route(app, "/v1/workspace", 27500, workspaceInputSchema, service(config, budget));
}
