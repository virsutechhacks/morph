import {
  type AnalysisModel,
  analysisModelSchema,
  type TokenUsage,
  tokenUsageSchema,
} from "@morph/contracts";
import OpenAI from "openai";
import { z } from "zod";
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
const errorSchema = z.object({
  error: z.object({ type: z.string(), code: z.number().optional() }),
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
export function gateway(key: string): Transport {
  const client = clientFor(key);
  return async (model, messages, signal) => {
    analysisModelSchema.parse(model);
    const raw: unknown = await client.chat.completions
      .create({ model, messages, stream: false, max_completion_tokens: outputLimit }, { signal })
      .catch((error: unknown) => {
        if (error instanceof OpenAI.APIConnectionTimeoutError)
          throw failure("analysis.timeout", "Gateway request timed out.");
        if (error instanceof OpenAI.APIError) throw refusal(error.status ?? 0, error.type);
        throw failure("gateway.provider_error", "Gateway unavailable.");
      });
    const error = errorSchema.safeParse(raw);
    if (error.success) throw refusal(error.data.error.code ?? 0, error.data.error.type);
    const response = resultSchema.safeParse(raw);
    if (!response.success) throw failure("analysis.unsupported", "Invalid Gateway completion.");
    const { model: reported, choices, usage } = response.data;
    if (reported !== undefined && reported !== model)
      throw failure("gateway.billing_blocked", "Unexpected model identifier. Benchmark stopped.");
    const usageFields = z
      .object({
        prompt_tokens: z.number(),
        completion_tokens: z.number(),
        total_tokens: z.number(),
      })
      .safeParse(usage);
    const counts = usageFields.data;
    const tokens = tokenUsageSchema.safeParse(
      counts && {
        prompt: counts.prompt_tokens,
        completion: counts.completion_tokens,
        total: counts.total_tokens,
      },
    );
    const choice = choices[0];
    const message = choice?.message;
    const finish = choice?.finish_reason;
    return {
      text: message?.content ?? "",
      finish:
        message?.refusal ||
        message?.tool_calls ||
        message?.function_call ||
        !(finish === "stop" || finish === "length")
          ? "unsupported"
          : finish,
      usage: tokens.data ?? null,
    };
  };
}

export type StreamTransport = (
  model: AnalysisModel,
  messages: Parameters<Transport>[1],
  signal: AbortSignal,
  delta: (text: string) => void,
) => Promise<TokenUsage | null>;
export function streamingGateway(key: string): StreamTransport {
  const client = clientFor(key);
  return async (model, messages, signal, delta) => {
    analysisModelSchema.parse(model);
    let stopped = false;
    let usage: TokenUsage | null = null;
    try {
      const stream = await client.chat.completions.create(
        {
          model,
          messages,
          stream: true,
          stream_options: { include_usage: true },
          max_completion_tokens: 2048,
        },
        { signal },
      );
      for await (const chunk of stream) {
        signal.throwIfAborted();
        const error = errorSchema.safeParse(chunk);
        if (error.success) throw refusal(error.data.error.code ?? 0, error.data.error.type);
        if (chunk.model && chunk.model !== model)
          throw failure(
            "gateway.billing_blocked",
            "Unexpected model identifier. Benchmark stopped.",
          );
        if (chunk.usage)
          usage = tokenUsageSchema.parse({
            prompt: chunk.usage.prompt_tokens,
            completion: chunk.usage.completion_tokens,
            total: chunk.usage.total_tokens,
          });
        if (!chunk.choices.length && chunk.usage) continue;
        const choice = chunk.choices[0];
        if (
          stopped ||
          chunk.choices.length !== 1 ||
          !choice ||
          choice.index !== 0 ||
          choice.delta.refusal ||
          choice.delta.function_call ||
          choice.delta.tool_calls
        )
          throw failure("generation.invalid", "Unsupported Gateway response.");
        if (choice.delta.content) delta(z.string().parse(choice.delta.content));
        if (choice.finish_reason !== null) {
          if (choice.finish_reason !== "stop")
            throw failure(
              "generation.incomplete",
              "Gateway stopped before finishing the interface.",
            );
          stopped = true;
        }
      }
      signal.throwIfAborted();
      if (!stopped) throw failure("generation.incomplete", "The generation stream ended early.");
      return usage;
    } catch (error) {
      if (error instanceof OpenAI.APIConnectionTimeoutError)
        throw failure("generation.timeout", "Gateway request timed out.");
      if (error instanceof OpenAI.APIError) {
        const detail = z
          .object({ type: z.string().optional(), code: z.number().optional() })
          .safeParse(error.error).data;
        throw refusal(error.status ?? detail?.code ?? 0, error.type ?? detail?.type);
      }
      throw error;
    }
  };
}
