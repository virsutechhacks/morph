import {
  type AnalysisInput,
  type IntentDraft,
  intentDraftSchema,
  sameSnapshot,
} from "@morph/contracts";
import type { Projection } from "./projection.js";
import { canonical } from "./validation.js";

/**
 * What a plan may cite: each alias with its 1-based source number, and the collection ids the
 * projection disclosed. Only identifiers, never evidence text, so a diagnostic record built from
 * it holds no page content (AD-48).
 */
export interface PlanningContext {
  sources: number;
  aliases: Record<string, number>;
  collections: string[];
}
export interface RejectionReason {
  kind:
    | "too-large"
    | "markdown-fence"
    | "json"
    | "schema"
    | "unknown-alias"
    | "relationship-self"
    | "relationship-ungrouped"
    | "role-span";
  path: string;
  detail: string;
}

export function planningContext(input: AnalysisInput, projection: Projection): PlanningContext {
  const aliases: Record<string, number> = {};
  for (const [alias, { reference }] of projection.aliases)
    aliases[alias] = input.pack.sources.findIndex((s) => sameSnapshot(s.key, reference)) + 1;
  const collections = (JSON.parse(projection.content) as { collections?: { id: string }[] })
    .collections;
  return {
    sources: input.pack.sources.length,
    aliases,
    collections: collections?.map((c) => c.id) ?? [],
  };
}

const at = (path: PropertyKey[]) => path.map(String).join(".") || "(root)";
const valueAt = (data: unknown, path: PropertyKey[]) =>
  path.reduce<unknown>(
    (node, key) =>
      node && typeof node === "object" ? (node as Record<PropertyKey, unknown>)[key] : undefined,
    data,
  );
const shown = (value: unknown) => {
  const text = JSON.stringify(value);
  return text === undefined ? "missing" : text.length > 80 ? `${text.slice(0, 77)}...` : text;
};

/** Evidence and role checks shared by grounding and diagnostics. Empty means grounded. */
export function groundingIssues(intent: IntentDraft, context: PlanningContext): RejectionReason[] {
  const issues: RejectionReason[] = [];
  const used = new Set(intent.groups.flatMap((g) => g.evidence));
  intent.relationships.forEach(({ left, right }, i) => {
    if (left === right)
      issues.push({
        kind: "relationship-self",
        path: `relationships.${i}`,
        detail: `${left} relates to itself`,
      });
    for (const [side, alias] of [
      ["left", left],
      ["right", right],
    ] as const)
      if (!used.has(alias))
        issues.push({
          kind: "relationship-ungrouped",
          path: `relationships.${i}.${side}`,
          detail: `${alias} is not cited in any group${alias in context.aliases ? "" : " and is not a supplied id"}`,
        });
  });
  intent.groups.forEach(({ role, evidence }, g) => {
    const sources = new Set<number>();
    evidence.forEach((alias, e) => {
      const source = context.aliases[alias];
      if (!source)
        issues.push({
          kind: "unknown-alias",
          path: `groups.${g}.evidence.${e}`,
          detail: `${alias} is not a supplied id`,
        });
      else sources.add(source);
    });
    if (
      ((role === "shared" || role === "conflict") && sources.size < 2) ||
      (role === "distinct" && sources.size !== 1)
    )
      issues.push({
        kind: "role-span",
        path: `groups.${g}`,
        detail: `role ${role} spans ${sources.size} source${sources.size === 1 ? "" : "s"} of ${context.sources}`,
      });
  });
  return issues;
}

/** Why a planning response was rejected, in the order validation would meet each problem. */
export function explain(text: string, context: PlanningContext): RejectionReason[] {
  if (Buffer.byteLength(text) > 32768)
    return [{ kind: "too-large", path: "(root)", detail: `${Buffer.byteLength(text)} bytes` }];
  const reasons: RejectionReason[] = [];
  if (/^\s*```/.test(text))
    reasons.push({ kind: "markdown-fence", path: "(root)", detail: "wrapped in a code fence" });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    reasons.push({ kind: "json", path: "(root)", detail: (error as Error).message.slice(0, 200) });
    return reasons;
  }
  const parsed = intentDraftSchema.safeParse(canonical(data));
  if (!parsed.success)
    return [
      ...reasons,
      ...parsed.error.issues.map((issue) => ({
        kind: "schema" as const,
        path: at(issue.path),
        detail: `${issue.code}: ${issue.message} (value ${shown(valueAt(data, issue.path))})`,
      })),
    ];
  return [...reasons, ...groundingIssues(parsed.data, context)];
}

/** One rejected planning response, retained only for authorized public benchmarks (AD-48). */
export interface PlanningRejection {
  at: string;
  model: string;
  promptVersion: string;
  attempt: number;
  repairOf: string | null;
  code: string;
  finish: string;
  characters: number;
  text: string;
  context: PlanningContext;
  reasons: RejectionReason[];
}
