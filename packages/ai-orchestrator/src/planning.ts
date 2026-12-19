import { type AnalysisInput, type IntentDraft, semanticPlanSchema } from "@morph/contracts";
import { failure } from "./failure.js";
import type { Projection } from "./projection.js";
import { promptVersion } from "./prompt.js";

export function ground(input: AnalysisInput, projection: Projection, intent: IntentDraft) {
  const invalid = () =>
    failure(
      "analysis.invalid_evidence",
      "The plan references evidence outside the authorized selection.",
    );
  const used = new Set(intent.groups.flatMap((group) => group.evidence));
  for (const { left, right } of intent.relationships)
    if (left === right || !used.has(left) || !used.has(right)) throw invalid();
  const bindings = Array.from(used, (alias) => {
    const binding = projection.aliases.get(alias);
    if (!binding) throw invalid();
    return binding;
  });
  const { sources, requestId, objective, scopeFingerprint, truncated, limitations, excluded } =
    input.pack;
  return semanticPlanSchema.parse({
    version: 1,
    promptVersion,
    generationId: input.generationId,
    requestId,
    scopeFingerprint,
    objective,
    sources,
    truncated,
    limitations,
    excluded,
    intent,
    bindings,
  });
}
