import {
  type AnalysisInput,
  type Benchmark,
  type CollectionSummary,
  type GatewayAttempt,
  type GenerationFrame,
  type GenerationModel,
  generationFrameSchema,
  libraryVersion,
  MorphError,
  maxProgram,
  type SemanticPlan,
  type TokenUsage,
} from "@morph/contracts";
import { ProgramError, specification, validateProgram } from "@morph/openui-runtime/validate";
import { generateSystemPrompt } from "@openuidev/lang-core";
import { designPolicy } from "./design-policy.js";
import { attempt } from "./diagnostics.js";
import { failure } from "./failure.js";
import { generationOutputLimit, type StreamTransport } from "./gateway.js";
import { project } from "./projection.js";
import { type SemanticService, stopCodes } from "./service.js";
import type { Budget } from "./usage.js";

type Input = AnalysisInput & { collections?: readonly CollectionSummary[] };
type Spec = typeof specification;
/**
 * The library shown to the model, without components the request cannot use (AD-47): source
 * sections need more than one source, and workspaces cannot load more records. The validator
 * still checks every program against the complete library, so this only removes prompt bytes.
 */
export function promptLibrary(sources: number): Spec {
  const omit = new Set(sources > 1 ? ["LoadMore"] : ["SourceSection"]);
  const ref = (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { $ref?: unknown }).$ref === "string" &&
    omit.has(((value as { $ref: string }).$ref.split("/").at(-1) ?? "") as string);
  // Union signatures such as "Stack(children: (A | B)[])" also name the omitted components.
  const sign = (text: string) =>
    [...omit].reduce(
      (out, name) =>
        out.replace(new RegExp(`\\s*\\|\\s*${name}\\b|\\b${name}\\s*\\|\\s*`, "g"), ""),
      text,
    );
  const prune = (value: unknown): unknown => {
    if (typeof value === "string") return sign(value);
    if (Array.isArray(value)) return value.filter((v) => !ref(v)).map(prune);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !omit.has(key))
        .map(([key, v]) => [
          key,
          key === "required" && Array.isArray(v) ? v.filter((n) => !omit.has(n)) : prune(v),
        ]),
    );
  };
  return prune(specification) as Spec;
}
export function generationMessages(
  plan: SemanticPlan,
  input: Input,
  repair: boolean,
  issue?: string | null,
  detail?: string | null,
) {
  const collections = input.collections ?? [];
  const view = project(input.pack, collections);
  return [
    {
      role: "system" as const,
      content: generateSystemPrompt({
        cloud: true,
        library: promptLibrary(input.pack.sources.length),
        promptOptions: designPolicy(input.pack.sources.length, collections.length, repair, issue, {
          pattern: plan.intent.pattern,
          pageKind: plan.intent.pageKind,
          task: plan.intent.task,
          detail,
        }),
      }),
    },
    {
      role: "user" as const,
      content: JSON.stringify({
        objective: plan.objective,
        requirements: input.pack.requirements?.map(({ id, text }) => ({ id, text })),
        intent: plan.intent,
      }),
    },
    { role: "user" as const, content: view.content },
  ];
}
type Accounting = Pick<Budget, "claim" | "stop" | "consumed"> & { limit?: number };
type Emit = (frame: GenerationFrame) => Promise<void>;
export class GenerationService {
  #active = false;
  constructor(
    private semantic: SemanticService,
    private model: GenerationModel,
    private transport: StreamTransport,
    private budget: Accounting,
    /** AD-51: a second free model generated from the identical plan and messages. */
    private candidate?: GenerationModel,
  ) {}
  /**
   * One candidate generation for the benchmark: same validated plan, messages, library and media
   * registry as the primary, one claim, no repair. Any failure is reported, never thrown.
   */
  async #benchmark(
    model: GenerationModel,
    messages: ReturnType<typeof generationMessages>,
    records: AnalysisInput["pack"]["records"],
    scope: Parameters<typeof validateProgram>[3],
    signal: AbortSignal,
  ): Promise<Benchmark> {
    const start = performance.now();
    const trace = attempt("generation", model, messages, generationOutputLimit);
    let raw = "",
      consumed = 0;
    try {
      consumed = this.budget.claim();
      const usage = await this.transport(
        model,
        messages,
        signal,
        (delta) => {
          raw += delta;
          if (raw.length > maxProgram) {
            trace.termination = "output-limit";
            throw failure("generation.invalid", "The candidate interface exceeds the size limit.");
          }
        },
        trace,
      );
      let program: string | null = null;
      try {
        program = validateProgram(raw, records, true, scope);
      } catch (error) {
        trace.parserError = error instanceof ProgramError ? error.issue : "syntax";
        if (error instanceof ProgramError && error.detail) trace.parserDetail = error.detail;
        trace.termination = "parser";
      }
      return {
        model,
        program,
        usage,
        consumed,
        durationMs: performance.now() - start,
        diagnostics: [trace],
        error: program ? null : "generation.invalid",
      };
    } catch (error) {
      if (error instanceof MorphError && stopCodes.has(error.code)) this.budget.stop();
      return {
        model,
        program: null,
        usage: trace.usage,
        consumed,
        durationMs: performance.now() - start,
        diagnostics: [trace],
        error: error instanceof MorphError ? error.code : "gateway.provider_error",
      };
    }
  }
  async run(input: Input, external: AbortSignal, emit: Emit) {
    const start = performance.now();
    const diagnostics: GatewayAttempt[] = [];
    const deadline = AbortSignal.timeout(75000);
    const signal = AbortSignal.any([external, deadline]);
    let sequence = 0,
      repair = false,
      owns = false;
    const { pack, generationId } = input;
    const scope = {
      sources: pack.sources.map((source) => source.key),
      collections: input.collections ?? [],
    };
    const frame = (data: object) =>
      generationFrameSchema.parse({
        generationId,
        key: pack.sources[0]?.key,
        requestId: pack.requestId,
        scopeFingerprint: pack.scopeFingerprint,
        library: libraryVersion,
        sequence: ++sequence,
        ...data,
      });
    const check = async (data: object) => {
      signal.throwIfAborted();
      await emit(frame(data));
      signal.throwIfAborted();
    };
    try {
      if (this.#active) throw failure("analysis.busy", "Another Morph is running.");
      owns = this.#active = true;
      await check({ state: "analyzing" });
      const result = await this.semantic.run(
        input,
        signal,
        () => {},
        async () => {
          repair = true;
          await check({ state: "repair" });
        },
        diagnostics,
      );
      if ("error" in result) throw new MorphError(result.error);
      if (result.state !== "completed")
        throw failure("analysis.invalid_output", "Analysis did not complete.");
      await check({ state: "review", plan: result.plan });
      // The candidate starts from exactly the messages the primary's first attempt receives.
      const benchmark =
        this.candidate && this.candidate !== this.model
          ? this.#benchmark(
              this.candidate,
              generationMessages(result.plan, input, repair),
              pack.records,
              scope,
              signal,
            )
          : undefined;
      let usage: TokenUsage | null = { prompt: 0, completion: 0, total: 0 };
      let issue: string | null = null;
      let detail: string | null = null;
      for (;;) {
        const messages = generationMessages(result.plan, input, repair, issue, detail);
        let raw = "",
          last = "",
          line = 0;
        signal.throwIfAborted();
        const consumed = this.budget.claim();
        const trace = attempt("generation", this.model, messages, generationOutputLimit);
        diagnostics.push(trace);
        const onDelta = (delta: string) => {
          signal.throwIfAborted();
          raw += delta;
          if (raw.length > maxProgram) {
            trace.termination = "output-limit";
            trace.parserError = "limit";
            throw failure("generation.invalid", "The generated interface exceeds the size limit.");
          }
          const boundary = raw.trimEnd().endsWith(")") ? raw.length : raw.lastIndexOf("\n");
          if (boundary <= line || sequence >= 68) return;
          line = boundary;
          let program: string;
          try {
            program = validateProgram(raw.slice(0, boundary), pack.records, false, scope);
          } catch {
            trace.previewErrors++;
            return;
          } // A split or invalid statement cannot replace the last validated preview.
          if (program && program !== last) {
            last = program;
            void emit(frame({ state: "streaming", program }));
          }
        };
        let attemptUsage: TokenUsage | null;
        try {
          attemptUsage = await this.transport(this.model, messages, signal, onDelta, trace);
        } catch (error) {
          if (
            !(error instanceof MorphError) ||
            error.code !== "generation.incomplete" ||
            trace.termination !== "truncated" ||
            repair ||
            consumed >= (this.budget.limit ?? 6)
          )
            throw error;
          attemptUsage = trace.usage;
        }
        signal.throwIfAborted();
        // A repaired result must include the preceding attempt. Never report a partial total.
        if (!attemptUsage || !usage) usage = null;
        else {
          usage.prompt += attemptUsage.prompt;
          usage.completion += attemptUsage.completion;
          usage.total += attemptUsage.total;
        }
        if (trace.termination === "truncated") {
          repair = true;
          await check({ state: "repair" });
          continue;
        }
        let program: string;
        try {
          program = validateProgram(raw, pack.records, true, scope);
        } catch (error) {
          trace.parserError = error instanceof ProgramError ? error.issue : "syntax";
          if (error instanceof ProgramError && error.detail) trace.parserDetail = error.detail;
          trace.termination = "parser";
          issue = trace.parserError;
          detail = trace.parserDetail ?? null;
          if (repair || consumed >= (this.budget.limit ?? 6))
            throw failure(
              "generation.invalid",
              "The generated layout or its sources could not be verified.",
            );
          repair = true;
          await check({ state: "repair" });
          continue;
        }
        const candidate = benchmark ? await benchmark : undefined;
        await check({
          state: "completed",
          diagnostics,
          ...(candidate ? { benchmark: candidate } : {}),
          program,
          metrics: {
            analysis: result.metrics,
            model: this.model,
            usage,
            consumed,
            durationMs: performance.now() - start,
          },
        });
        return;
      }
    } catch (error) {
      if (error instanceof MorphError && stopCodes.has(error.code)) this.budget.stop();
      const reason = external.aborted
        ? failure("analysis.cancelled", "Morph cancelled.")
        : deadline.aborted
          ? failure("generation.timeout", "Morph timed out.")
          : error instanceof MorphError
            ? error
            : failure("gateway.provider_error", "Gateway unavailable. Check your connection.");
      await emit(
        frame({
          diagnostics,
          state: external.aborted ? "cancelled" : "failed",
          error: reason.toPayload(),
        }),
      );
    } finally {
      if (owns) this.#active = false;
    }
  }
}
