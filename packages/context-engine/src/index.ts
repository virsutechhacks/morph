import { createHash } from "node:crypto";
import {
  type ContextPack,
  type ContextRequest,
  contextPackSchema,
  contextRequestSchema,
  type Inspection,
  MorphError,
  type SearchHit,
  type SearchResult,
  type SnapshotKey,
  sameSnapshot,
  searchResultSchema,
} from "@morph/contracts";

const digest = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
// One token per UTF-8 byte of the complete serialized pack. Deliberately conservative
// for byte-level tokenizers, including punctuation, escaped strings and metadata.
const cost = (data: unknown) => Buffer.byteLength(JSON.stringify(data));
const stale = () =>
  new MorphError({
    code: "capture.stale",
    source: "desktop",
    message: "A selected source changed. Refresh the capture.",
    retryable: true,
  });

function relevance(hit: SearchHit) {
  const completeness = hit.fields.length
    ? hit.fields.filter((f) => f.text).length / hit.fields.length
    : 1;
  return Math.round(
    1000 *
      (Math.log2(1 + hit.lexical) +
        2 * Math.min(3, hit.headingMatches) +
        (hit.region === "main" ? 2 : 0) +
        (hit.kind === "heading" ? 1 : 0) +
        (hit.reference.unit === "block" ? 0 : 1) +
        2 * completeness +
        (hit.reference.presence === "present" &&
        hit.lastSeenRevision === hit.reference.captureRevision
          ? 2
          : 0) -
        (hit.confidence === "ambiguous" ? 2 : 0)),
  );
}
// A plain-text value adds only "type: text" and seven nulls to every field. Dropping it keeps the
// displayed text and every numeric, date, unit, currency, flag or qualifier inference.
function informative(value: SearchHit["fields"][number]["value"]) {
  return (
    !!value &&
    (value.type !== "text" ||
      value.number !== null ||
      value.numberMax !== null ||
      value.unit !== null ||
      value.currency !== null ||
      value.date !== null ||
      value.flag !== null ||
      value.qualifier !== null)
  );
}
export function compact(hit: SearchHit): SearchHit {
  if (!hit.fields.some((f) => f.value && !informative(f.value))) return hit;
  return {
    ...hit,
    fields: hit.fields.map((f) => (informative(f.value) ? f : { ...f, value: null })),
  };
}
// A dataset or table header unit repeats the labels its member rows already carry.
const container = (hit: SearchHit) =>
  hit.reference.unit === "block" && (hit.kind === "dataset" || hit.kind === "table");
type Limitation = ContextPack["limitations"][number];
function limitations(pack: ContextPack) {
  const flags = new Set<Limitation>();
  const currencies = new Set<string>(),
    units = new Set<string>();
  const values = new Map<string, number>();
  for (const s of pack.sources) {
    if (s.coverage.status === "partial" || Object.values(s.coverage.unsupported).some(Boolean))
      flags.add("partial-capture");
    if (s.truncatedHistory) flags.add("history-truncated");
  }
  if (
    pack.excluded.some((e, i) => e.notRetrieved === pack.sources[i]?.units && !e.searchLimited) ||
    // Leading content keeps a workspace source represented. It is never a lexical match.
    pack.sources.some(
      (s) => !pack.records.some((r) => r.lexical > 0 && sameSnapshot(s.key, r.reference)),
    )
  )
    flags.add("no-match");
  for (const r of pack.records) {
    if (r.reference.presence === "previously-observed") flags.add("previously-observed");
    if (r.confidence === "ambiguous") flags.add("ambiguous-identity");
    const identity = r.table?.rowLabel ?? r.fields[0]?.text;
    for (const field of r.fields) {
      if (!field.text) flags.add("missing-values");
      const value = field.value;
      if (value?.currency) currencies.add(value.currency);
      if (value?.unit) units.add(value.unit);
      if (!identity || !field.label || value?.number == null || field.labelSource === "generated")
        continue;
      const key = JSON.stringify([
        identity,
        field.label,
        value.unit,
        value.currency,
        value.qualifier,
      ]);
      if (values.has(key) && values.get(key) !== value.number) flags.add("potential-conflict");
      values.set(key, value.number);
    }
  }
  if (currencies.size > 1) flags.add("mixed-currencies");
  if (units.size > 1) flags.add("mixed-units");
  return [...flags];
}
function packResults(request: ContextRequest, search: SearchResult[]): ContextPack {
  const single = search.length === 1;
  const scopeFingerprint = digest(request.sources);
  const pack: ContextPack = {
    schemaVersion: 1,
    mode: single ? "single" : "multi",
    scopeFingerprint,
    requestId: digest([scopeFingerprint, request.objective]),
    objective: request.objective,
    trust: "untrusted-web-content",
    sources: search.map((s) => s.source),
    records: [],
    excluded: search.map(({ source, hits, limited }) => ({
      tabId: source.key.tabId,
      notRetrieved: source.units - hits.length,
      duplicates: 0,
      budget: 0,
      searchLimited: limited,
    })),
    limitations: [],
    truncated: search.some((s) => s.limited),
    estimatedTokens: 0,
    budget: single ? 12000 : 24000,
  };
  const ranked = search
    .flatMap(({ hits }, index) => hits.map((hit) => ({ index, hit, score: relevance(hit) })))
    .sort((a, b) => b.score - a.score || a.index - b.index || a.hit.order - b.hit.order);
  const seen = new Set<string>();
  const hosts = new Set(
    ranked
      .filter(({ hit }) => hit.reference.unit !== "block")
      .map(({ index, hit }) => `${index}/${hit.reference.blockId}`),
  );
  const candidates = ranked.flatMap(({ index, hit: found, score }, i) => {
    const exclusion = pack.excluded[index];
    if (!exclusion) throw stale();
    if (container(found) && hosts.has(`${index}/${found.reference.evidenceId}`)) {
      exclusion.duplicates++;
      return [];
    }
    const hit = compact(found);
    // Keep equal text from different sources and distinct structured entities.
    const key = JSON.stringify([
      index,
      hit.kind,
      hit.headings,
      hit.text,
      hit.fields,
      hit.reference.target,
      hit.reference.unit === "block" ? null : hit.reference.logicalId,
    ]);
    if (seen.has(key)) {
      exclusion.duplicates++;
      return [];
    }
    seen.add(key);
    const record = { ...hit, score, rank: i + 1 };
    exclusion.budget++;
    return [{ record, index, bytes: cost(record) + 1, exclusion }];
  });
  // Reserve enough for every possible limitation, estimatedTokens digits and commas.
  let remaining = pack.budget - cost(pack) - 256;
  if (remaining < 0)
    throw new MorphError({
      code: "context.capacity",
      message:
        "Source metadata exceeds the pack budget. Select fewer sources or shorten the objective.",
      source: "desktop",
      retryable: false,
    });
  const share = Math.floor(remaining / search.length);
  const spent = search.map(() => 0);
  const selected = new Set<number>();
  // First pass protects each source's equal share. Redistribute unused space in rank order.
  for (const fair of [true, false]) {
    for (const { index, record, bytes, exclusion } of candidates) {
      const used = spent[index] ?? 0;
      if (selected.has(record.rank) || bytes > remaining || (fair && used + bytes > share))
        continue;
      selected.add(record.rank);
      spent[index] = used + bytes;
      remaining -= bytes;
      exclusion.budget--;
      pack.records.push(record);
    }
  }
  const order = new Map(request.sources.map((s, i) => [s.tabId, i]));
  pack.records.sort(
    (a, b) =>
      (order.get(a.reference.tabId) ?? 0) - (order.get(b.reference.tabId) ?? 0) ||
      a.order - b.order,
  );
  pack.truncated ||= pack.excluded.some((e) => e.budget > 0);
  pack.limitations = limitations(pack);
  while (pack.estimatedTokens !== cost(pack)) pack.estimatedTokens = cost(pack);
  return contextPackSchema.parse(pack);
}

const sparse = 4;
/** Multi-tab only. A source with fewer than four matches gains its leading main content. */
async function backfill(
  key: SnapshotKey,
  result: SearchResult,
  outline: (key: SnapshotKey, limit: number) => Promise<SearchResult>,
) {
  if (result.hits.length >= sparse) return result;
  const lead = searchResultSchema.parse(await outline(key, 12));
  if (!sameSnapshot(key, lead.source.key)) throw stale();
  const known = new Set(result.hits.map((h) => h.reference.evidenceId));
  const hits = [...result.hits];
  for (const hit of lead.hits) {
    if (hit.lexical !== 0 || hit.reference.unit !== "block" || !sameSnapshot(key, hit.reference))
      throw stale();
    if (known.has(hit.reference.evidenceId)) continue;
    known.add(hit.reference.evidenceId);
    if (hits.length < 80) hits.push(hit);
  }
  return { ...result, hits };
}

export async function assembleContext(
  input: ContextRequest,
  retrieve: (key: SnapshotKey, objective: string) => Promise<SearchResult>,
  current: (key: SnapshotKey) => boolean,
  outline?: (key: SnapshotKey, limit: number) => Promise<SearchResult>,
): Promise<Inspection> {
  const request = contextRequestSchema.parse(input);
  const check = () => {
    if (!request.sources.every(current)) throw stale();
  };
  check();
  const start = performance.now();
  const search: SearchResult[] = [];
  for (const key of request.sources) {
    check();
    let result = searchResultSchema.parse(await retrieve(key, request.objective));
    if (outline && request.sources.length > 1) result = await backfill(key, result, outline);
    if (
      !sameSnapshot(key, result.source.key) ||
      result.hits.some((h) => !sameSnapshot(h.reference, key) || h.reference.presence === "removed")
    )
      throw stale();
    search.push(result);
  }
  check();
  const fetched = performance.now();
  const pack = packResults(request, search);
  check();
  return { pack, search, searchMs: fetched - start, assemblyMs: performance.now() - fetched };
}
