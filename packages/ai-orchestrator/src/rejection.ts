import {
  type AnalysisInput,
  type IntentDraft,
  intentDraftSchema,
  sameSnapshot,
} from "@morph/contracts";
import type { Projection } from "./projection.js";
import { canonical, planBody } from "./validation.js";

/**
 * What a plan may cite: each alias with its 1-based source number, and the collection ids the
 * projection disclosed. Only identifiers, never evidence text, so a diagnostic record built from
 * it holds no page content (AD-48).
 */
export interface PlanningContext {
  sources: number;
  aliases: Record<string, number>;
  collections: string[];
  /** Registered media asset ids (P14D). */
  media?: string[];
  /** Supplied objective requirement ids (P14D). */
  requirements?: string[];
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
    | "role-span"
    | "unknown-media"
    | "unknown-requirement"
    | "coverage-evidence";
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
    media: projection.media.map((m) => m.id),
    requirements: input.pack.requirements?.map((r) => r.id) ?? [],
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
  // Plan v2: every cited alias is supplied, every asset registered, every requirement known.
  const cite = (list: readonly string[] | undefined, path: string) =>
    list?.forEach((alias, i) => {
      if (!context.aliases[alias])
        issues.push({
          kind: "unknown-alias",
          path: `${path}.${i}`,
          detail: `${alias} is not a supplied id`,
        });
    });
  cite(intent.primary, "primary");
  cite(intent.stages, "stages");
  intent.media?.forEach((id, i) => {
    if (!context.media?.includes(id))
      issues.push({
        kind: "unknown-media",
        path: `media.${i}`,
        detail: `${id} is not a registered asset`,
      });
  });
  const seen = new Set<string>();
  intent.coverage?.forEach(({ requirement, status, evidence }, i) => {
    if (!context.requirements?.includes(requirement) || seen.has(requirement))
      issues.push({
        kind: "unknown-requirement",
        path: `coverage.${i}.requirement`,
        detail: `${requirement} is not a supplied requirement or repeats one`,
      });
    seen.add(requirement);
    cite(evidence, `coverage.${i}.evidence`);
    if ((status === "unsupported") !== (evidence.length === 0))
      issues.push({
        kind: "coverage-evidence",
        path: `coverage.${i}`,
        detail: `${status} coverage with ${evidence.length} cited ids`,
      });
  });
  return issues;
}

/** Why a planning response was rejected, in the order validation would meet each problem. */
export function explain(text: string, context: PlanningContext): RejectionReason[] {
  if (Buffer.byteLength(text) > 32768)
    return [{ kind: "too-large", path: "(root)", detail: `${Buffer.byteLength(text)} bytes` }];
  text = planBody(text);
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

/**
 * What a repair is told about the rejected attempt (AD-49): fixed sentences built from the reason
 * kind, the schema path and the validation code only. Never model text, offending values or page
 * content, so the repair prompt carries nothing the first request did not.
 */
export function repairFeedback(reasons: readonly RejectionReason[]): string[] {
  const code = (detail: string) => /^[a-z_]+/.exec(detail)?.[0] ?? "invalid";
  // One fixed sentence per kind. The Record type keeps the set exhaustive.
  const sentence: Record<RejectionReason["kind"], (r: RejectionReason) => string> = {
    "too-large": () => "The response exceeded the size limit.",
    "markdown-fence": () =>
      "The response was wrapped in a markdown code fence. Return the raw JSON object only.",
    json: () => "The response was not one valid JSON object.",
    schema: (r) => `Field ${r.path} does not match the schema (${code(r.detail)}).`,
    "unknown-alias": (r) => `${r.path} cites an id that was not supplied.`,
    "relationship-self": (r) => `${r.path} relates an id to itself.`,
    "relationship-ungrouped": (r) =>
      `${r.path} names an id that no group cites. Cite it in a group or remove that relationship.`,
    "role-span": (r) => `${r.path} uses a role that does not span the sources it requires.`,
    "unknown-media": (r) => `${r.path} names a media id that was not supplied.`,
    "unknown-requirement": (r) =>
      `${r.path} names a requirement id that was not supplied, or repeats one.`,
    "coverage-evidence": (r) =>
      `${r.path} must cite ids when supported or partial, and none when unsupported.`,
  };
  const lines = reasons.map((r) => sentence[r.kind](r));
  return [...new Set(lines)].slice(0, 6);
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
