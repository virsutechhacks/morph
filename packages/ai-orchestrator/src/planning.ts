import { type AnalysisInput, type IntentDraft, semanticPlanSchema } from "@morph/contracts";
import { failure } from "./failure.js";
import type { Projection } from "./projection.js";
import { promptVersion } from "./prompt.js";
import { groundingIssues, planningContext } from "./rejection.js";

export function ground(input: AnalysisInput, projection: Projection, intent: IntentDraft) {
  // Every alias belongs to exactly one authorized source, and cross-source roles must span them.
  if (groundingIssues(intent, planningContext(input, projection)).length)
    throw failure(
      "analysis.invalid_evidence",
      "The plan references evidence outside the authorized selection.",
    );
  const assets = new Map(projection.media.map((m) => [m.id, m.alias]));
  const used = new Set([
    ...intent.groups.flatMap((group) => group.evidence),
    ...(intent.primary ?? []),
    ...(intent.stages ?? []),
    ...(intent.coverage ?? []).flatMap((c) => c.evidence),
    ...(intent.media ?? []).flatMap((id) => assets.get(id) ?? []),
  ]);
  const bindings = Array.from(used, (alias) => {
    const binding = projection.aliases.get(alias);
    if (!binding) throw failure("analysis.invalid_evidence", "Unknown evidence.");
    return binding;
  });
  const { sources, requestId, objective, scopeFingerprint, truncated, limitations, excluded } =
    input.pack;
  return semanticPlanSchema.parse({
    version: 2,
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
