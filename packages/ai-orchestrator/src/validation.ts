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

export function parseOutput(text: string): IntentDraft {
  try {
    if (Buffer.byteLength(text) <= 32768)
      return intentDraftSchema.parse(canonical(JSON.parse(text)));
  } catch {
    // Never propagate model content, parser details or validation inputs.
    throw failure("analysis.invalid_output", "Expected a valid semantic JSON object.");
  }
  throw failure("analysis.truncated", "The semantic response exceeds the output limit.");
}
