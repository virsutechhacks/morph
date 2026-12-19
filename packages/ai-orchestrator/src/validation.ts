import { type IntentDraft, intentDraftSchema } from "@morph/contracts";
import { failure } from "./failure.js";

export function parseOutput(text: string): IntentDraft {
  try {
    if (Buffer.byteLength(text) <= 32768) return intentDraftSchema.parse(JSON.parse(text));
  } catch {
    // Never propagate model content, parser details or validation inputs.
    throw failure("analysis.invalid_output", "Expected a valid semantic JSON object.");
  }
  throw failure("analysis.truncated", "The semantic response exceeds the output limit.");
}
