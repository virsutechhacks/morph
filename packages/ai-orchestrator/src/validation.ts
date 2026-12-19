import { type IntentDraft, intentDraftSchema } from "@morph/contracts";
import { failure } from "./failure.js";

// AD-48 diagnosis: Flash listed the relationship intent "compare" under interactions, whose
// vocabulary is the local controls only. These relationship words carry no control or
// permission there, so they are dropped. Any other unknown value still fails validation.
const relationshipIntents = new Set(["compare", "group", "order", "inspect-together"]);
export function canonical(data: unknown): unknown {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const { interactions } = data as { interactions?: unknown };
  if (!Array.isArray(interactions)) return data;
  return {
    ...data,
    interactions: interactions.filter(
      (value) => typeof value !== "string" || !relationshipIntents.has(value),
    ),
  };
}

// AD-50 permits just one labelled outer wrapper. Count bytes before normalization.
export function planBody(text: string): string {
  const body = /^\x60{3}json[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}$/.exec(text.trim())?.[1];
  return body !== undefined && !body.includes("\x60\x60\x60") ? body : text;
}

export function parseOutput(text: string): IntentDraft {
  try {
    if (Buffer.byteLength(text) <= 32768)
      return intentDraftSchema.parse(canonical(JSON.parse(planBody(text))));
  } catch {
    // Never propagate model content, parser details or validation inputs.
    throw failure("analysis.invalid_output", "Expected a valid semantic JSON object.");
  }
  throw failure("analysis.truncated", "The semantic response exceeds the output limit.");
}
