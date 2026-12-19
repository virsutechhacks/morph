import { createHash } from "node:crypto";
import { urlEligibility } from "@morph/capture-engine";
import {
  type ContextPack,
  contextRequestSchema,
  type SemanticPlan,
  sameSnapshot,
} from "@morph/contracts";
import { redactSecrets } from "@morph/page-graph";
import { failure } from "./failure.js";

export const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const size = (data: unknown) => Buffer.byteLength(JSON.stringify(data));
const deny = () =>
  failure(
    "analysis.ineligible",
    "Only eligible public evidence and a non-sensitive objective can be analyzed.",
  );

function checkText(data: unknown): void {
  if (typeof data === "string") {
    if (
      redactSecrets(data).count ||
      /\b(?:set-cookie|cookie|authorization|password|passwd|token|api[_-]?key|secret|sessionid)\s*[:=]|\bBearer\s+\S+|\bsk-th-|[\w.+-]+@[\w.-]+\.[a-z]{2,}|<\/?[a-z][^>]*>|\b(?:\d[ -]?){13,19}\b/i.test(
        data,
      )
    )
      throw deny();
    for (const [url] of data.matchAll(/https?:\/\/[^\s"'<>]+/gi))
      if (urlEligibility(url, { allowLoopback: false }).length) throw deny();
  } else if (data && typeof data === "object") Object.values(data).forEach(checkText);
}

// Only the serialized projection leaves the backend. The alias table always stays local.
export function project(pack: ContextPack) {
  const keys = pack.sources.map((s) => s.key);
  if (
    !contextRequestSchema.safeParse({ objective: pack.objective, sources: keys }).success ||
    digest(keys) !== pack.scopeFingerprint ||
    digest([pack.scopeFingerprint, pack.objective]) !== pack.requestId ||
    !pack.records.length ||
    size(pack) !== pack.estimatedTokens ||
    pack.excluded.length !== keys.length
  )
    throw deny();
  checkText(pack.objective);
  const sources = pack.sources.map(({ key, url, capturedAt, coverage, pageType, retention }, i) => {
    const exclusion = pack.excluded[i];
    if (
      !exclusion ||
      exclusion.tabId !== key.tabId ||
      retention !== "session" ||
      urlEligibility(url, { allowLoopback: false }).length ||
      coverage.excluded.sensitiveFields
    )
      throw deny();
    const { tabId: _, ...omitted } = exclusion;
    return {
      id: i + 1,
      host: new URL(url).hostname,
      capturedAt,
      pageType,
      coverage: coverage.status,
      reasons: coverage.reasons,
      unsupported: coverage.unsupported,
      omitted,
    };
  });
  const aliases = new Map<string, SemanticPlan["bindings"][number]>();
  const seen = new Set<string>();
  const records = pack.records.map((r, i) => {
    const reference = r.reference;
    const index = keys.findIndex((k) => sameSnapshot(k, reference));
    const source = pack.sources[index];
    const identity = JSON.stringify([reference.snapshotId, reference.evidenceId]);
    if (
      !source ||
      reference.url !== source.url ||
      reference.capturedAt !== source.capturedAt ||
      reference.presence === "removed" ||
      r.lastSeenRevision > reference.captureRevision ||
      seen.has(identity)
    )
      throw deny();
    seen.add(identity);
    const id = `e${i + 1}`;
    aliases.set(id, { alias: id, reference, field: null });
    const fields = r.fields.map(({ text, label, labelSource, columns, value }, field) => {
      const alias = `${id}.${field}`;
      if (text?.trim()) aliases.set(alias, { alias, reference, field });
      return {
        id: text?.trim() ? alias : undefined,
        label,
        labelSource,
        columns,
        text,
        type: value?.type,
        unit: value?.unit ?? undefined,
        currency: value?.currency ?? undefined,
        qualifier: value?.qualifier ?? undefined,
      };
    });
    return {
      id,
      source: index + 1,
      kind: r.kind,
      headings: r.headings,
      table: r.table,
      confidence: r.confidence,
      presence: reference.presence,
      instructionLike: r.instructionLike,
      ...(fields.length ? { fields } : { text: r.text }),
    };
  });
  const data = {
    trust: pack.trust,
    sources,
    records,
    limitations: pack.limitations,
    truncated: pack.truncated,
  };
  checkText(data);
  const evidence = size(data);
  if (evidence > pack.budget) throw deny();
  return { aliases, evidence, content: JSON.stringify(data) };
}
export type Projection = ReturnType<typeof project>;
