import {
  type AnalysisInput,
  type IntentDraft,
  sameSnapshot,
  semanticPlanSchema,
} from "@morph/contracts";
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
  // Every alias belongs to exactly one authorized source. Cross-source roles must span them.
  const sourceOf = (alias: string) => {
    const reference = projection.aliases.get(alias)?.reference;
    const index = input.pack.sources.findIndex(
      (s) => !!reference && sameSnapshot(s.key, reference),
    );
    if (index < 0) throw invalid();
    return index;
  };
  for (const { role, evidence } of intent.groups) {
    const spanned = new Set(evidence.map(sourceOf)).size;
    if (
      ((role === "shared" || role === "conflict") && spanned < 2) ||
      (role === "distinct" && spanned !== 1)
    )
      throw invalid();
  }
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
