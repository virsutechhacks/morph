import { dirname, join } from "node:path";
import { Budget, gateway, metrics, SemanticService } from "@morph/ai-orchestrator";
import {
  type ApiEnvironment,
  analysisFrameSchema,
  analysisInputSchema,
  packRequestLimits,
  repairCheckSchema,
} from "@morph/contracts";
import type { FastifyInstance } from "fastify";

export function registerAnalysis(app: FastifyInstance, config: ApiEnvironment, devEnvFile: string) {
  const model = config.MORPH_ANALYSIS_MODEL;
  const authorized =
    config.MORPH_P8_AUTHORIZED === "yes" && config.MORPH_P8_VERIFIED_FREE_MODEL === model;
  const service =
    authorized && config.THESYS_API_KEY
      ? new SemanticService({
          model,
          budget: new Budget(join(dirname(devEnvFile), ".p8-budget")),
          transport: gateway(config.THESYS_API_KEY),
        })
      : null;
  const approvals = new Map<string, () => void>();
  app.post("/v1/analysis/repair", { bodyLimit: 512 }, async (request, reply) => {
    const check = repairCheckSchema.safeParse(request.body);
    if (!check.success) return reply.code(400).send();
    const id = JSON.stringify(check.data);
    const approve = approvals.get(id);
    if (!approve) return reply.code(409).send();
    approvals.delete(id);
    approve();
    return reply.code(204).send();
  });
  app.post("/v1/analysis", { bodyLimit: packRequestLimits.analysis }, async (request, reply) => {
    const parsed = analysisInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send();
    const input = parsed.data;
    const identity = { generationId: input.generationId, requestId: input.pack.requestId };
    const abort = new AbortController();
    reply.hijack();
    const stream = reply.raw;
    stream.once("close", () => abort.abort());
    stream.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    function send(frame: unknown) {
      if (!abort.signal.aborted)
        stream.write(`data: ${JSON.stringify(analysisFrameSchema.parse(frame))}\n\n`);
    }
    const check = repairCheckSchema.parse({ ...identity, check: "repair" });
    const id = JSON.stringify(check);
    const confirmRepair = () =>
      new Promise<void>((resolve) => {
        approvals.set(id, resolve);
        send(check);
      });
    try {
      if (!service) {
        send({
          ...identity,
          state: "failed",
          metrics: metrics(model),
          error: {
            code: config.THESYS_API_KEY ? "analysis.unauthorized" : "credentials.missing",
            message: config.THESYS_API_KEY
              ? "Benchmark approval and verified free account access are required."
              : "Gateway credential missing in the backend.",
            source: "api",
            retryable: false,
          },
        });
        return;
      }
      send(await service.run(input, abort.signal, send, confirmRepair));
    } finally {
      approvals.delete(id);
      stream.end();
    }
  });
}
