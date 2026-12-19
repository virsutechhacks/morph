import {
  finishReasonSchema,
  type GatewayAttempt,
  gatewayAttemptSchema,
  providerCodeSchema,
  tokenUsageSchema,
} from "@morph/contracts";
import { z } from "zod";

export function attempt(
  stage: GatewayAttempt["stage"],
  requested: GatewayAttempt["requested"],
  messages: unknown,
  maxTokens: number,
): GatewayAttempt {
  return {
    stage,
    requested,
    returned: null,
    status: null,
    providerCode: null,
    finish: null,
    interimChoices: 0,
    chunks: 0,
    characters: 0,
    maxTokens,
    promptBytes: Buffer.byteLength(JSON.stringify(messages)),
    firstContentMs: null,
    durationMs: 0,
    termination: "pending",
    previewErrors: 0,
    parserError: null,
    usage: null,
  };
}

export function reportedModel(trace: GatewayAttempt, model: unknown) {
  if (model === undefined) return;
  trace.returned = gatewayAttemptSchema.shape.returned.safeParse(model).data ?? "other";
}

export function finishReason(trace: GatewayAttempt, reason: unknown) {
  if (reason == null) {
    trace.interimChoices++;
    return;
  }
  trace.finish = finishReasonSchema.safeParse(reason).data ?? "other";
  trace.termination =
    reason === "stop"
      ? "stop"
      : reason === "length" || reason === "max_tokens"
        ? "truncated"
        : "provider-finish";
}

const usageFields = z.object({
  prompt_tokens: z.number(),
  completion_tokens: z.number(),
  total_tokens: z.number(),
});
export function usageOf(raw: unknown) {
  const counts = usageFields.safeParse(raw).data;
  if (!counts) return null;
  return (
    tokenUsageSchema.safeParse({
      prompt: counts.prompt_tokens,
      completion: counts.completion_tokens,
      total: counts.total_tokens,
    }).data ?? null
  );
}

export function providerError(trace: GatewayAttempt, status: number | undefined, code: unknown) {
  if (status && status >= 100 && status <= 599) trace.status = status;
  trace.providerCode = providerCodeSchema.safeParse(code).data ?? "other";
  trace.termination = "provider-error";
}
