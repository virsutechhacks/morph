import { createHash } from "node:crypto";
import {
  type ContextPack,
  type ContextRequest,
  contentTerms,
  contextPackSchema,
  contextRequestSchema,
  displayableMedia,
  type Inspection,
  localCost,
  MorphError,
  maxPackRecords,
  modelCost,
  modelRecordCost,
  objectiveRequirements,
  packLimits,
  type SearchHit,
  type SearchResult,
  type SnapshotKey,
  sameSnapshot,
  searchResultSchema,
} from "@morph/contracts";

const digest = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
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
/** What one source contributes beyond the objective search (P14D). */
export interface SourceExtras {
  /** One search per objective requirement, in requirement order. */
  requirements: SearchResult[];
  /** Leading main-region content units, in document order. */
  lead: SearchHit[];
  /** Main-region headings and image evidence, in document order. */
  structure: SearchHit[];
}
// Reference sections carry citations and links, not explanation.
const BOILERPLATE =
  /^(?:see also|notes?|references?|citations?|sources?|bibliography|further reading|external links|footnotes)$/i;
/** Top-level section titles: the shallowest heading level below the page title. */
function sectionsOf(structure: readonly SearchHit[]) {
  const headings = structure.filter((h) => h.kind === "heading" && h.headings.length > 0);
  const depth = Math.min(...headings.map((h) => h.headings.length));
  return headings
    .filter((h) => h.headings.length === depth && !BOILERPLATE.test(h.text.trim()))
    .map((h) => h.text.trim().slice(0, 80))
    .slice(0, 16);
}
const leaf = (hit: SearchHit) => JSON.stringify(hit.headings);
type Candidate = {
  index: number;
  hit: SearchHit;
  score: number;
  requirements: Set<number>;
  lead: number | null;
  media: boolean;
  record?: ContextPack["records"][number];
  bytes: number;
};
function packResults(
  request: ContextRequest,
  search: SearchResult[],
  extras: SourceExtras[] = [],
): ContextPack {
  const single = search.length === 1;
  const scopeFingerprint = digest(request.sources);
  const requirements = objectiveRequirements(request.objective);
  const pack: ContextPack = {
    schemaVersion: 2,
    mode: single ? "single" : "multi",
    scopeFingerprint,
    requestId: digest([scopeFingerprint, request.objective]),
    objective: request.objective,
    trust: "untrusted-web-content",
    sources: search.map((s) => s.source),
    records: [],
    requirements: requirements.map((r) => ({ ...r, matched: 0 })),
    sections: search.map((_, i) => sectionsOf(extras[i]?.structure ?? [])),
    excluded: search.map(({ source, limited }) => ({
      tabId: source.key.tabId,
      notRetrieved: source.units,
      duplicates: 0,
      budget: 0,
      searchLimited: limited,
    })),
    limitations: [],
    truncated: search.some((s) => s.limited),
    estimatedTokens: 0,
    localBytes: 0,
    budget: single ? packLimits.single : packLimits.multi,
  };
  // Merge every retrieval per source by evidence id, keeping the strongest lexical match.
  const bySource = search.map(() => new Map<string, Candidate>());
  const add = (index: number, hit: SearchHit, how: { requirement?: number; lead?: number }) => {
    const map = bySource[index];
    if (!map) throw stale();
    const id = hit.reference.evidenceId;
    const known = map.get(id);
    const candidate: Candidate = known ?? {
      index,
      hit,
      score: relevance(hit),
      requirements: new Set(),
      lead: null,
      media:
        hit.kind === "image" &&
        !!hit.media &&
        displayableMedia(hit.media) &&
        hit.region === "main" &&
        !hit.instructionLike,
      bytes: 0,
    };
    if (known && hit.lexical > known.hit.lexical) {
      candidate.hit = {
        ...hit,
        headingMatches: Math.max(hit.headingMatches, known.hit.headingMatches),
      };
      candidate.score = relevance(candidate.hit);
    }
    if (how.requirement !== undefined && hit.lexical > 0)
      candidate.requirements.add(how.requirement);
    if (how.lead !== undefined) candidate.lead = Math.min(candidate.lead ?? how.lead, how.lead);
    map.set(id, candidate);
  };
  search.forEach((s, index) => {
    // A single-part objective is its own requirement.
    for (const hit of s.hits) add(index, hit, requirements.length === 1 ? { requirement: 0 } : {});
    const extra = extras[index];
    extra?.requirements.forEach((r, n) => {
      if (r.limited) pack.truncated = true;
      for (const hit of r.hits) add(index, hit, { requirement: n });
    });
    extra?.lead.forEach((hit, order) => {
      add(index, hit, { lead: order });
    });
    for (const hit of extra?.structure ?? [])
      if (hit.kind === "image" || hit.kind === "code" || hit.reference.unit === "record")
        add(index, hit, {});
  });
  // Deduplicate equal content within a source and container headers whose rows are present.
  const hosts = new Set(
    bySource.flatMap((map, index) =>
      [...map.values()]
        .filter(({ hit }) => hit.reference.unit !== "block")
        .map(({ hit }) => `${index}/${hit.reference.blockId}`),
    ),
  );
  const seen = new Set<string>();
  const pools = bySource.map((map, index) => {
    const exclusion = pack.excluded[index];
    if (!exclusion) throw stale();
    exclusion.notRetrieved = Math.max(0, (search[index]?.source.units ?? 0) - map.size);
    const kept: Candidate[] = [];
    const ranked = [...map.values()].sort((a, b) => b.score - a.score || a.hit.order - b.hit.order);
    for (const c of ranked) {
      if (container(c.hit) && hosts.has(`${index}/${c.hit.reference.evidenceId}`)) {
        exclusion.duplicates++;
        continue;
      }
      const hit = compact(c.hit);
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
        continue;
      }
      seen.add(key);
      c.hit = hit;
      exclusion.budget++;
      kept.push(c);
    }
    kept.forEach((c, i) => {
      c.record = { ...c.hit, score: c.score, rank: i + 1 };
      c.bytes = modelRecordCost(c.record) + 1;
    });
    return kept;
  });
  // Reserve room for collection summaries, limitations and estimate digits.
  let remaining = pack.budget - modelCost(pack) - 640;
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
  const chosen = new Set<Candidate>();
  const perSection = new Map<string, number>();
  const take = (c: Candidate, limit: number, sectionCap = Infinity) => {
    const used = spent[c.index] ?? 0;
    const section = `${c.index}/${leaf(c.hit)}`;
    if (
      chosen.has(c) ||
      // Citation, link and further-reading sections explain nothing.
      c.hit.headings.some((h) => BOILERPLATE.test(h.trim())) ||
      c.bytes > remaining ||
      used + c.bytes > limit ||
      pack.records.length >= maxPackRecords ||
      (!c.media && (perSection.get(section) ?? 0) >= sectionCap)
    )
      return false;
    chosen.add(c);
    if (!c.media) perSection.set(section, (perSection.get(section) ?? 0) + 1);
    spent[c.index] = used + c.bytes;
    remaining -= c.bytes;
    const exclusion = pack.excluded[c.index];
    if (exclusion) exclusion.budget--;
    if (c.record) pack.records.push(c.record);
    return true;
  };
  pools.forEach((pool, index) => {
    // 1. The introduction: the first leading explanatory units, at most 30% of the share.
    // Taglines, hatnotes and bylines are short; prefer units of at least twenty words.
    const leading = pool
      .filter((c) => c.lead !== null && c.hit.kind !== "heading")
      .sort((a, b) => (a.lead ?? 0) - (b.lead ?? 0));
    const substantive = leading.filter((c) => (c.hit.text.match(/\S+/g)?.length ?? 0) >= 20);
    const lead = (substantive.length ? substantive : leading).slice(0, 2);
    for (const c of lead) take(c, Math.floor(share * 0.3));
    // 2. Source media with captions, preferring sections the objective reaches, at most 15%.
    const reached = new Set(
      pool.filter((c) => c.requirements.size || c.hit.lexical > 0).map((c) => leaf(c.hit)),
    );
    // P14F: relevance, then a caption that explains the image, then content-sized images.
    const area = (c: Candidate) => {
      const m = c.hit.media;
      const size = (m?.naturalWidth || m?.width || 0) * (m?.naturalHeight || m?.height || 0);
      return size >= 240 * 160 ? 1 : 0;
    };
    const media = pool
      .filter((c) => c.media)
      .sort(
        (a, b) =>
          Number(reached.has(leaf(b.hit))) - Number(reached.has(leaf(a.hit))) ||
          Number(b.hit.lexical > 0) - Number(a.hit.lexical > 0) ||
          Number(!!b.hit.media?.caption) - Number(!!a.hit.media?.caption) ||
          area(b) - area(a) ||
          a.hit.order - b.hit.order,
      )
      .slice(0, single ? 6 : 3);
    const mediaLimit = (spent[index] ?? 0) + Math.floor(share * 0.15);
    for (const c of media) take(c, mediaLimit);
    // 2b. A collection's leading records in page order (a listing's stories, products or films),
    // when the page has one, at most 35% of the share. Records keep their own images.
    const groups = new Map<string, Candidate[]>();
    for (const c of pool)
      if (c.hit.reference.unit === "record" && c.hit.kind === "dataset")
        groups.set(c.hit.reference.blockId, [...(groups.get(c.hit.reference.blockId) ?? []), c]);
    const weight = (g: Candidate[]) => g.length + (g.some((c) => c.hit.media) ? 8 : 0);
    const collection = ([...groups.values()].sort((a, b) => weight(b) - weight(a))[0] ?? []).sort(
      (a, b) => a.hit.order - b.hit.order,
    );
    if (collection.length >= 3) {
      const collectionLimit = (spent[index] ?? 0) + Math.floor(share * 0.35);
      for (const c of collection.slice(0, single ? 12 : 6)) take(c, collectionLimit, 12);
    }
    // 2c. The leading code examples of documentation, objective-relevant sections first, at most
    // 20% of the share.
    const examples = pool
      .filter((c) => c.hit.kind === "code")
      .sort(
        (a, b) =>
          Number(reached.has(leaf(b.hit))) - Number(reached.has(leaf(a.hit))) ||
          a.hit.order - b.hit.order,
      )
      .slice(0, 3);
    const exampleLimit = (spent[index] ?? 0) + Math.floor(share * 0.2);
    for (const c of examples) take(c, exampleLimit, 3);
    // 3. Every requirement in turn, two units per section, sharing 80% of what is left.
    if (requirements.length) {
      const lists = requirements.map((_, n) =>
        pool.filter((c) => c.requirements.has(n) && !c.media),
      );
      const limit = (spent[index] ?? 0) + Math.floor((share - (spent[index] ?? 0)) * 0.8);
      const cursor = requirements.map(() => 0);
      for (let progress = true; progress; ) {
        progress = false;
        lists.forEach((list, n) => {
          for (let at = cursor[n] ?? 0; at < list.length; ) {
            const c = list[at++];
            cursor[n] = at;
            if (c && take(c, limit, 2)) {
              progress = true;
              break;
            }
          }
        });
      }
    }
    // 4. Breadth: the best unit of each section not yet represented, then up to three per
    // section by overall rank.
    for (const c of pool) take(c, share, 1);
    for (const c of pool) take(c, share, 3);
  });
  // Redistribute unused space across sources in rank order.
  pools
    .flat()
    .sort((a, b) => b.score - a.score || a.index - b.index || a.hit.order - b.hit.order)
    .forEach((c) => {
      take(c, Number.POSITIVE_INFINITY, 4);
    });
  const order = new Map(request.sources.map((s, i) => [s.tabId, i]));
  pack.records.sort(
    (a, b) =>
      (order.get(a.reference.tabId) ?? 0) - (order.get(b.reference.tabId) ?? 0) ||
      a.order - b.order,
  );
  pack.requirements = requirements.map((r, n) => ({
    ...r,
    matched: [...chosen].filter((c) => c.requirements.has(n)).length,
  }));
  pack.truncated ||= pack.excluded.some((e) => e.budget > 0);
  pack.limitations = limitations(pack);
  if (pack.requirements.some((r) => !r.matched)) pack.limitations.push("requirement-unmatched");
  while (pack.estimatedTokens !== modelCost(pack)) pack.estimatedTokens = modelCost(pack);
  while (pack.localBytes !== localCost(pack)) pack.localBytes = localCost(pack);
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
  structure?: (key: SnapshotKey) => Promise<SearchResult>,
): Promise<Inspection> {
  const request = contextRequestSchema.parse(input);
  const check = () => {
    if (!request.sources.every(current)) throw stale();
  };
  const verify = (key: SnapshotKey, result: SearchResult) => {
    if (
      !sameSnapshot(key, result.source.key) ||
      result.hits.some((h) => !sameSnapshot(h.reference, key) || h.reference.presence === "removed")
    )
      throw stale();
    return result;
  };
  check();
  const start = performance.now();
  const search: SearchResult[] = [];
  const extras: SourceExtras[] = [];
  const requirements = objectiveRequirements(request.objective);
  for (const key of request.sources) {
    check();
    // P14G: the objective search also uses content words, so "organize a visit using the
    // information on this page" cannot rank passages that merely say "information" or "page".
    const query = contentTerms(request.objective).join(" ") || request.objective;
    let result = searchResultSchema.parse(await retrieve(key, query));
    if (outline && request.sources.length > 1) result = await backfill(key, result, outline);
    search.push(verify(key, result));
    // Requirement searches use content words only, so function words cannot dominate ranking.
    const parts: SearchResult[] = [];
    if (requirements.length > 1)
      for (const r of requirements) {
        check();
        parts.push(verify(key, searchResultSchema.parse(await retrieve(key, r.terms.join(" ")))));
      }
    const lead = outline ? verify(key, searchResultSchema.parse(await outline(key, 10))).hits : [];
    const shape = structure ? verify(key, searchResultSchema.parse(await structure(key))).hits : [];
    if (lead.some((h) => h.lexical !== 0) || shape.some((h) => h.lexical !== 0)) throw stale();
    extras.push({ requirements: parts, lead, structure: shape });
  }
  check();
  const fetched = performance.now();
  const pack = packResults(request, search, extras);
  check();
  return { pack, search, searchMs: fetched - start, assemblyMs: performance.now() - fetched };
}
