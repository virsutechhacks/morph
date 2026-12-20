import { createHash } from "node:crypto";
import { urlEligibility } from "@morph/capture-engine";
import {
  type CollectionSummary,
  type ContextPack,
  collectionsMatch,
  contextRequestSchema,
  localCost,
  mediaRegistry,
  mediaView,
  modelCost,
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
// Defaults (strong identity, present, not instruction-like, markup labels) are omitted.
// Collections disclose only their source, size and sampled ids, never unsent records.
export function project(pack: ContextPack, collections: readonly CollectionSummary[] = []) {
  const keys = pack.sources.map((s) => s.key);
  if (
    !contextRequestSchema.safeParse({ objective: pack.objective, sources: keys }).success ||
    digest(keys) !== pack.scopeFingerprint ||
    digest([pack.scopeFingerprint, pack.objective]) !== pack.requestId ||
    !pack.records.length ||
    modelCost(pack) !== pack.estimatedTokens ||
    localCost(pack) !== pack.localBytes ||
    pack.excluded.length !== keys.length ||
    !collectionsMatch(pack, collections)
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
      sections: pack.sections?.[i]?.length ? pack.sections[i] : undefined,
    };
  });
  // Registered assets only: an id and descriptive metadata, never an address.
  const media = mediaRegistry(pack.records);
  const assetOf = new Map(media.map((asset) => [asset.index, asset.id]));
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
        label: label ?? undefined,
        generated: labelSource === "generated" || undefined,
        columns,
        text,
        type: value?.type,
        unit: value?.unit ?? undefined,
        currency: value?.currency ?? undefined,
        qualifier: value?.qualifier ?? undefined,
      };
    });
    const collection = collections.find(
      (c) => c.source === index + 1 && c.host === reference.blockId && reference.unit !== "block",
    );
    return {
      id,
      source: index + 1,
      collection: collection?.alias,
      kind: r.kind,
      headings: r.headings.length ? r.headings : undefined,
      table: r.table,
      confidence: r.confidence === "strong" ? undefined : r.confidence,
      presence: reference.presence === "present" ? undefined : reference.presence,
      instructionLike: r.instructionLike || undefined,
      media: assetOf.has(i) ? { id: assetOf.get(i), ...mediaView(r.media, r.headings) } : undefined,
      ...(fields.length ? { fields } : { text: r.text }),
    };
  });
  const data = {
    trust: pack.trust,
    requirements: pack.requirements?.map(({ id, text, matched }) => ({ id, text, matched })),
    sources,
    records,
    collections: collections.length
      ? collections.map((c) => ({
          id: c.alias,
          source: c.source,
          available: c.available,
          // Sampled ids are a sample of the captured records, never the page (P14F corrections).
          sampled: records.filter((r) => r.collection === c.alias).map((r) => r.id),
          capture: c.limited ? "stopped before the end of the page" : "every record on the page",
        }))
      : undefined,
    limitations: pack.limitations,
    truncated: pack.truncated,
  };
  checkText(data);
  const evidence = size(data);
  if (evidence > pack.budget) throw deny();
  return { aliases, evidence, media, content: JSON.stringify(data) };
}
export type Projection = ReturnType<typeof project>;
