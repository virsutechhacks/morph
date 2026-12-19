import {
  type AnalysisEvent,
  type AnalysisInput,
  type AnalysisMetrics,
  type AnalysisModel,
  type CollectionSummary,
  type GatewayAttempt,
  MorphError,
  type MorphErrorCode,
} from "@morph/contracts";
import { PlanCache } from "./cache.js";
import { attempt } from "./diagnostics.js";
import { failure } from "./failure.js";
import type { Transport } from "./gateway.js";
import { ground } from "./planning.js";
import { project } from "./projection.js";
import { outputLimit, prompt, promptVersion } from "./prompt.js";
import { explain, type PlanningRejection, planningContext, repairFeedback } from "./rejection.js";
import { type Budget, metrics } from "./usage.js";
import { parseOutput } from "./validation.js";

interface Options {
  model: AnalysisModel;
  transport: Transport;
  budget: Pick<Budget, "claim" | "consumed" | "stop"> & { limit?: number };
  timeoutMs?: number;
  /** AD-48: receives rejected planning responses on authorized public benchmarks only. */
  rejections?: (record: PlanningRejection) => void;
}
export const stopCodes = new Set([
  "gateway.authentication_failed",
  "gateway.promotion_blocked",
  "gateway.limit_exceeded",
  "gateway.billing_blocked",
]);
const repairable = new Set([
  "analysis.truncated",
  "analysis.invalid_output",
  "analysis.invalid_evidence",
]);

async function bounded<T>(operation: Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted();
  let stop = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
  });
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([operation, cancelled]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

export class SemanticService {
  readonly #cache = new PlanCache();
  #active = false;
  constructor(private readonly options: Options) {}
  async run(
    input: AnalysisInput & { collections?: readonly CollectionSummary[] },
    external: AbortSignal,
    emit: (event: AnalysisEvent) => void,
    confirmRepair: (signal: AbortSignal) => Promise<void>,
    diagnostics?: GatewayAttempt[],
  ): Promise<AnalysisEvent> {
    const { model, budget, transport } = this.options;
    const start = performance.now();
    const data: AnalysisMetrics = metrics(model);
    const identity = { generationId: input.generationId, requestId: input.pack.requestId };
    const snapshot = () => ({
      ...identity,
      metrics: structuredClone({ ...data, durationMs: performance.now() - start }),
    });
    const timeout = AbortSignal.timeout(this.options.timeoutMs ?? 35000);
    const signal = AbortSignal.any([external, timeout]);
    let active = false;
    try {
      signal.throwIfAborted();
      const view = project(input.pack, input.collections);
      const key = this.#cache.key(model, input.pack, input.collections);
      const cached = this.#cache.get(key);
      data.consumed = budget.consumed;
      data.estimated = prompt(input.pack.objective, view).estimated;
      if (cached) {
        data.cache = "hit";
        emit({ ...snapshot(), state: "validating" });
        const plan = ground(input, view, cached);
        data.evidence = "verified";
        return { ...snapshot(), state: "completed", plan };
      }
      if (this.#active) throw failure("analysis.busy", "Another analysis is running.");
      this.#active = active = true;
      let repair: MorphErrorCode | undefined;
      let feedback: string[] = [];
      for (;;) {
        const request = prompt(input.pack.objective, view, repair, feedback);
        signal.throwIfAborted();
        data.estimated = request.estimated;
        data.consumed = budget.claim();
        data.attempts++;
        emit({ ...snapshot(), state: "analyzing" });
        const trace = attempt("analysis", model, request.messages, outputLimit);
        diagnostics?.push(trace);
        const answer = await bounded(transport(model, request.messages, signal, trace), signal);
        signal.throwIfAborted();
        if (answer.usage) data.usage.push(answer.usage);
        emit({ ...snapshot(), state: "validating" });
        try {
          if (answer.finish === "unsupported")
            throw failure("analysis.unsupported", "Unsupported model response.");
          if (answer.finish === "length")
            throw failure("analysis.truncated", "The model output was truncated.");
          const draft = parseOutput(answer.text);
          const plan = ground(input, view, draft);
          signal.throwIfAborted();
          data.evidence = "verified";
          this.#cache.set(key, draft);
          return { ...snapshot(), state: "completed", plan };
        } catch (error) {
          if (!(error instanceof MorphError)) throw error;
          if (
            error.code === "analysis.invalid_evidence" ||
            error.code === "analysis.invalid_output"
          ) {
            trace.parserError = "semantic";
            trace.termination = "parser";
          }
          if (error.code === "analysis.invalid_evidence") data.evidence = "invalid";
          // Identifier-only reasons, used for the repair and for authorized diagnostics.
          let reasons: ReturnType<typeof explain> = [];
          let context: ReturnType<typeof planningContext> | undefined;
          if (repairable.has(error.code))
            try {
              context = planningContext(input, view);
              reasons = explain(answer.text, context);
            } catch {
              reasons = [];
            }
          if (this.options.rejections && context)
            try {
              this.options.rejections({
                at: new Date().toISOString(),
                model,
                promptVersion,
                attempt: data.attempts,
                repairOf: repair ?? null,
                code: error.code,
                finish: answer.finish,
                characters: answer.text.length,
                text: answer.text.slice(0, 32768),
                context,
                reasons,
              });
            } catch {
              // Diagnostics never change the outcome of a request.
            }
          if (repair || !repairable.has(error.code)) throw error;
          repair = error.code;
          feedback = repairFeedback(reasons);
          if (data.consumed >= (budget.limit ?? 6)) throw error;
          await bounded(confirmRepair(signal), signal);
        }
      }
    } catch (error) {
      if (error instanceof MorphError && stopCodes.has(error.code)) budget.stop();
      const reason = external.aborted
        ? failure("analysis.cancelled", "Analysis cancelled.")
        : timeout.aborted
          ? failure("analysis.timeout", "Analysis deadline reached.")
          : error instanceof MorphError
            ? error
            : failure("gateway.provider_error", "Analysis unavailable.");
      return {
        ...snapshot(),
        state: external.aborted ? "cancelled" : "failed",
        error: reason.toPayload(),
      };
    } finally {
      if (active) this.#active = false;
    }
  }
}
