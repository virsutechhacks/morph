import {
  type AnalysisModel,
  analysisModelSchema,
  type GatewayAttempt,
  type GenerationModel,
  generationModelSchema,
  MorphError,
  type TokenUsage,
} from "@morph/contracts";
import OpenAI from "openai";
import { z } from "zod";
import { attempt, finishReason, providerError, reportedModel, usageOf } from "./diagnostics.js";
import { failure } from "./failure.js";
import { outputLimit, type prompt } from "./prompt.js";

export interface Completion {
  text: string;
  finish: "stop" | "length" | "unsupported";
  usage: TokenUsage | null;
}
export type Transport = (
  model: AnalysisModel,
  messages: ReturnType<typeof prompt>["messages"],
  signal: AbortSignal,
  trace?: GatewayAttempt,
) => Promise<Completion>;

function refusal(status: number, type: unknown) {
  if (type === "promotion_blocked" || type === "ERR_FREE_MODEL_LIMIT")
    return failure("gateway.promotion_blocked", "Free model allowance exhausted.");
  if (
    status === 402 ||
    [
      "org_inactive",
      "org_blocked",
      "enrollment_incomplete",
      "insufficient_balance",
      "ERR_BILLING_THRESHOLD_EXCEEDED",
      "billing_error",
    ].includes(String(type)) ||
    String(type).startsWith("byok_")
  )
    return failure("gateway.billing_blocked", "Unexpected billing requirement. Benchmark stopped.");
  if (status === 429 || type === "limit_exceeded" || type === "ERR_QUOTA_EXCEEDED")
    return failure("gateway.limit_exceeded", "Gateway rate or quota limit reached.");
  if (
    status === 401 ||
    status === 403 ||
    ["authentication_error", "invalid_api_key", "permission_error"].includes(String(type))
  )
    return failure("gateway.authentication_failed", "Gateway rejected the credential.");
  if (status === 400 || status === 422)
    return failure("analysis.unsupported", "Gateway rejected this model request.");
  return failure("gateway.provider_error", "Gateway unavailable.");
}
const resultSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable(),
        message: z.object({
          content: z.string().nullish(),
          refusal: z.string().nullish(),
          tool_calls: z.unknown().optional(),
          function_call: z.unknown().optional(),
        }),
      }),
    )
    .length(1),
  usage: z.unknown().optional(),
});
function clientFor(key: string) {
  if (!key.trim()) throw failure("credentials.missing", "Gateway key missing.");
  return new OpenAI({
    apiKey: key,
    baseURL: "https://api.thesys.dev/v1",
    maxRetries: 0,
    timeout: 30000,
    organization: null,
    project: null,
    webhookSecret: null,
    logLevel: "off",
    fetchOptions: { redirect: "error" },
  });
}
function mapFailure(error: unknown, trace: GatewayAttempt, signal: AbortSignal) {
  if (signal.aborted || error instanceof OpenAI.APIConnectionTimeoutError) {
    trace.termination =
      signal.aborted && signal.reason?.name !== "TimeoutError" ? "cancelled" : "timeout";
    return trace.termination === "cancelled"
      ? failure("analysis.cancelled", "Morph cancelled.")
      : failure(
          trace.stage === "analysis" ? "analysis.timeout" : "generation.timeout",
          "Gateway request timed out.",
        );
  }
  if (error instanceof MorphError) {
    if (trace.termination === "pending" || trace.termination === "stop")
      trace.termination = "invalid-response";
    return error;
  }
  if (error instanceof OpenAI.APIError && !(error instanceof OpenAI.APIConnectionError)) {
    const detail = z
      .object({ type: z.string().optional(), code: z.union([z.string(), z.number()]).optional() })
      .safeParse(error.error).data;
    const code = detail?.code ?? error.code;
    const type = error.type ?? detail?.type ?? code;
    providerError(trace, error.status, code ?? type);
    return refusal(error.status ?? (typeof code === "number" ? code : 0), type);
  }
  trace.termination =
    error instanceof SyntaxError || error instanceof z.ZodError ? "invalid-response" : "transport";
  return failure("gateway.provider_error", "Gateway stream unavailable.");
}

function checkModel(trace: GatewayAttempt, model: unknown) {
  reportedModel(trace, model);
  if (model !== undefined && model !== trace.requested) {
    trace.termination = "provider-error";
    throw failure("gateway.billing_blocked", "Unexpected model identifier. Benchmark stopped.");
  }
}

export function gateway(key: string): Transport {
  const client = clientFor(key);
  return async (
    model,
    messages,
    signal,
    trace = attempt("analysis", model, messages, outputLimit),
  ) => {
    analysisModelSchema.parse(model);
    const start = performance.now();
    try {
      const { data, response } = await client.chat.completions
        .create({ model, messages, stream: false, max_completion_tokens: outputLimit }, { signal })
        .withResponse();
      trace.status = response.status;
      const error = z
        .object({
          error: z.object({ type: z.string(), code: z.union([z.string(), z.number()]).optional() }),
        })
        .safeParse(data).data?.error;
      if (error) {
        providerError(trace, undefined, error.code ?? error.type);
        throw refusal(typeof error.code === "number" ? error.code : 0, error.type);
      }
      const parsed = resultSchema.safeParse(data);
      if (!parsed.success) throw failure("analysis.unsupported", "Invalid Gateway completion.");
      checkModel(trace, parsed.data.model);
      trace.usage = usageOf(parsed.data.usage);
      const choice = parsed.data.choices[0];
      const message = choice?.message;
      const finish = choice?.finish_reason;
      finishReason(trace, finish);
      const text = message?.content ?? "";
      trace.characters = text.length;
      if (text) trace.firstContentMs = performance.now() - start;
      return {
        text,
        finish:
          message?.refusal ||
          message?.tool_calls ||
          message?.function_call ||
          !(finish === "stop" || finish === "length")
            ? "unsupported"
            : finish,
        usage: trace.usage,
      };
    } catch (error) {
      throw mapFailure(error, trace, signal);
    } finally {
      trace.durationMs = performance.now() - start;
    }
  };
}

export const generationOutputLimit = 8192;
export type StreamTransport = (
  model: GenerationModel,
  messages: Parameters<Transport>[1],
  signal: AbortSignal,
  delta: (text: string) => void,
  trace?: GatewayAttempt,
) => Promise<TokenUsage | null>;

export function streamingGateway(key: string): StreamTransport {
  const client = clientFor(key);
  return async (
    model,
    messages,
    signal,
    delta,
    trace = attempt("generation", model, messages, generationOutputLimit),
  ) => {
    generationModelSchema.parse(model);
    const start = performance.now();
    try {
      const { data: stream, response } = await client.chat.completions
        .create(
          {
            model,
            messages,
            stream: true,
            stream_options: { include_usage: true },
            max_completion_tokens: trace.maxTokens,
          },
          { signal },
        )
        .withResponse();
      trace.status = response.status;
      for await (const chunk of stream) {
        signal.throwIfAborted();
        trace.chunks++;
        checkModel(trace, chunk.model);
        if (chunk.usage) trace.usage = usageOf(chunk.usage) ?? trace.usage;
        if (!Array.isArray(chunk.choices))
          throw failure("generation.invalid", "Missing Gateway choices.");
        // Empty usage/metadata frames do not finish an interface.
        if (chunk.choices.length === 0) continue;
        const choice = chunk.choices[0];
        if (trace.finish !== null || chunk.choices.length !== 1 || !choice || choice.index !== 0)
          throw failure("generation.invalid", "Unexpected Gateway choice.");
        const part = choice.delta;
        finishReason(trace, choice.finish_reason);
        if (part?.refusal || part?.function_call || part?.tool_calls || (!part && !trace.finish))
          throw failure("generation.invalid", "Unsupported Gateway response.");
        if (part?.content != null) {
          const content = z.string().parse(part.content);
          if (content.length) {
            trace.firstContentMs ??= performance.now() - start;
            trace.characters += content.length;
            delta(content);
          }
        }
      }
      signal.throwIfAborted();
      // Drain the stream for the SDK's separate usage frame before deciding the result.
      if (!trace.finish) {
        trace.termination = "no-finish";
        throw failure("generation.incomplete", "The generation stream ended early.");
      }
      if (trace.finish !== "stop")
        throw failure("generation.incomplete", "Gateway stopped before finishing the interface.");
      return trace.usage;
    } catch (error) {
      throw mapFailure(error, trace, signal);
    } finally {
      trace.durationMs = performance.now() - start;
    }
  };
}
