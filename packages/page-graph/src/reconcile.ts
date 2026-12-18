import {
  type CaptureLimit,
  type CaptureSource,
  captureLimits,
  type EvidenceId,
  type GraphBlock,
  type GraphChanges,
  type HistoricalEvidence,
  type IdentityConfidence,
  type IdentityStrategy,
  type LogicalId,
  type PageGraph,
  type RawBlock,
  type RawTargetedCapture,
  type RawVirtualizationSignals,
  reconciliationLimits,
} from "@morph/contracts";
import {
  type BlockCaptureMeta,
  type BuildMetadata,
  buildPageGraphWithMeta,
  classifyPage,
  countBlocks,
  type PageGraphBody,
} from "./build.js";
import { hash64, truncate } from "./text.js";
import { canonicalIdentity } from "./url.js";

type DatasetBlock = Extract<GraphBlock, { kind: "dataset" }>;
type DatasetRecord = DatasetBlock["records"][number];
type TableBlock = Extract<GraphBlock, { kind: "table" }>;
type TableRow = TableBlock["rows"][number];

/** Lightweight identity record retained for explicitly removed units so reinsertion keeps identity. */
export interface TombstoneEntry {
  logicalId: LogicalId;
  evidenceId: EvidenceId;
  evidenceVersion: number;
  previousEvidenceId: EvidenceId | null;
  firstSeenRevision: number;
  lastSeenRevision: number;
  removedAtRevision: number;
  unit: "block" | "table-row" | "record";
  blockLogicalId: LogicalId;
  kind: GraphBlock["kind"];
  scope: string | null;
  ownId: string | null;
  key: string | null;
  keySource: DatasetRecord["keySource"] | null;
  canonicalUrl: string | null;
  posInSet: number | null;
  contentHash: string;
}

export interface TargetTokenBinding {
  blockLogicalId: LogicalId;
  kind: GraphBlock["kind"];
  region: GraphBlock["region"];
  sectionId: GraphBlock["sectionId"];
  scope: string;
  address: string;
}

export interface ScrollState {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface DatasetMemory {
  scroll: ScrollState | null;
  containerId: string | null;
  containerSignature: string | null;
  signature: string | null;
  /** True once DOM slot recycling has been observed in this dataset; demotes slot-derived keys. */
  slotRecyclingDetected: boolean;
  recordOffsets: Map<LogicalId, number | null>;
  recordSlotKeys: Map<LogicalId, string | null>;
}

/**
 * Bounded per-page-instance in-memory reconciliation state. Lives only while the page instance is
 * active in memory and is discarded on navigation, reload, crash or tab close.
 */
export interface ReconciliationLedger {
  pageInstanceId: number;
  canonicalUrl: string;
  scroll: ScrollState | null;
  /** Highest evidence version ever issued per logical entity in this page instance. */
  versionCounters: Map<LogicalId, number>;
  /** All evidence ids ever issued in this page instance, to guarantee collision-free versioning. */
  usedEvidenceIds: Set<string>;
  /** All logical ids ever issued in this page instance. */
  usedLogicalIds: Set<string>;
  /** Explicit tombstones for removed units, keyed by logicalId, bounded LRU/FIFO. */
  tombstones: Map<LogicalId, TombstoneEntry>;
  /** Per-dataset scroll and virtualization hints keyed by dataset logicalId. */
  datasets: Map<LogicalId, DatasetMemory>;
  /** Block metadata from the previous capture keyed by block logicalId. */
  blockOwnIds: Map<LogicalId, string | null>;
  blockScopes: Map<LogicalId, string>;
  /** Isolated-world container tokens mapped to their current reconciled blocks. */
  targetTokens: Map<string, TargetTokenBinding>;
}

export interface ReconcileOptions {
  ledger?: ReconciliationLedger;
  prevMeta?: BuildMetadata;
  nextMeta?: BuildMetadata;
  captureMode?: "full" | "targeted" | "full-fallback";
  /** True when bounded infinite-scroll loading explicitly detected end-of-content. */
  endOfContent?: boolean;
}

export interface ReconcileResult {
  graph: PageGraphBody;
  changes: GraphChanges;
  ledger: ReconciliationLedger;
}

export interface TargetedReconcileOptions {
  captureId: string;
  source: Pick<
    CaptureSource,
    "tabId" | "pageInstanceId" | "navigationEpoch" | "captureRevision" | "capturedAt" | "httpStatus"
  >;
  ledger: ReconciliationLedger;
  deadline?: number;
  now?: () => number;
}

export type TargetedReconcileResult =
  | { fallbackRequired: true; reason: string }
  | {
      fallbackRequired: false;
      graph: PageGraphBody;
      changes: GraphChanges;
      ledger: ReconciliationLedger;
    };

/** Initializes a reconciliation ledger from the first capture of a page instance. */
export function createLedger(
  graph: PageGraph | PageGraphBody,
  meta?: BuildMetadata,
): ReconciliationLedger {
  const ledger: ReconciliationLedger = {
    pageInstanceId: graph.source.pageInstanceId,
    canonicalUrl: graph.source.canonicalUrl,
    scroll: meta?.scroll ?? null,
    versionCounters: new Map(),
    usedEvidenceIds: new Set(),
    usedLogicalIds: new Set(),
    tombstones: new Map(),
    datasets: new Map(),
    blockOwnIds: new Map(),
    blockScopes: new Map(),
    targetTokens: new Map(),
  };
  seedLedgerFromGraph(ledger, graph, meta);
  return ledger;
}

function seedLedgerFromGraph(
  ledger: ReconciliationLedger,
  graph: PageGraph | PageGraphBody,
  meta?: BuildMetadata,
): void {
  ledger.targetTokens.clear();
  for (const block of graph.blocks) {
    ledger.usedEvidenceIds.add(block.id);
    ledger.usedLogicalIds.add(block.logicalId);
    recordVersion(ledger, block.logicalId, block.evidenceVersion);
    const bMeta = meta?.blocks.get(block.id);
    const scope = bMeta?.scope ?? scopeFromAddress(block.address);
    ledger.blockScopes.set(block.logicalId, scope);
    if (bMeta) {
      ledger.blockOwnIds.set(block.logicalId, bMeta.ownId);
      if (bMeta.targetToken) {
        ledger.targetTokens.set(bMeta.targetToken, {
          blockLogicalId: block.logicalId,
          kind: block.kind,
          region: block.region,
          sectionId: block.sectionId,
          scope,
          address: block.address,
        });
      }
    }
    if (block.kind === "table") {
      for (const row of block.rows) {
        ledger.usedEvidenceIds.add(row.id);
        ledger.usedLogicalIds.add(row.logicalId);
        recordVersion(ledger, row.logicalId, row.evidenceVersion);
      }
    } else if (block.kind === "dataset") {
      const dsMem: DatasetMemory = {
        scroll: bMeta?.virtualization
          ? {
              scrollTop: bMeta.virtualization.scrollTop,
              scrollHeight: bMeta.virtualization.scrollHeight,
              clientHeight: bMeta.virtualization.clientHeight,
            }
          : null,
        containerId: bMeta?.containerId ?? null,
        containerSignature: bMeta?.containerSignature ?? null,
        signature: bMeta?.signature ?? null,
        slotRecyclingDetected: false,
        recordOffsets: new Map(),
        recordSlotKeys: new Map(),
      };
      block.records.forEach((rec, i) => {
        ledger.usedEvidenceIds.add(rec.id);
        ledger.usedLogicalIds.add(rec.logicalId);
        recordVersion(ledger, rec.logicalId, rec.evidenceVersion);
        const rMeta = bMeta?.records[i];
        dsMem.recordOffsets.set(rec.logicalId, rMeta?.virtualOffset ?? null);
        dsMem.recordSlotKeys.set(rec.logicalId, rMeta?.slotKey ?? null);
      });
      ledger.datasets.set(block.logicalId, dsMem);
    }
  }
  for (const hist of graph.historicalEvidence) {
    ledger.usedEvidenceIds.add(hist.evidenceId);
    ledger.usedLogicalIds.add(hist.logicalId);
    recordVersion(ledger, hist.logicalId, hist.evidenceVersion);
  }
  boundLedger(ledger);
}

function recordVersion(ledger: ReconciliationLedger, logicalId: LogicalId, version: number): void {
  const prev = ledger.versionCounters.get(logicalId) ?? 0;
  if (version > prev) ledger.versionCounters.set(logicalId, version);
}

function boundLedger(ledger: ReconciliationLedger): void {
  const limit = reconciliationLimits.maxLedgerEntriesPerTab;
  while (ledger.tombstones.size > limit) {
    const oldest = ledger.tombstones.keys().next().value;
    if (oldest === undefined) break;
    ledger.tombstones.delete(oldest);
  }
  while (ledger.versionCounters.size > limit * 2) {
    const oldest = ledger.versionCounters.keys().next().value;
    if (oldest === undefined) break;
    ledger.versionCounters.delete(oldest);
  }
  while (ledger.usedEvidenceIds.size > limit * 4) {
    const oldest = ledger.usedEvidenceIds.values().next().value;
    if (oldest === undefined) break;
    ledger.usedEvidenceIds.delete(oldest);
  }
  while (ledger.usedLogicalIds.size > limit * 2) {
    const oldest = ledger.usedLogicalIds.values().next().value;
    if (oldest === undefined) break;
    ledger.usedLogicalIds.delete(oldest);
  }
}

function scopeFromAddress(address: string): string {
  const bracket = address.lastIndexOf("[");
  return bracket === -1 ? address : address.slice(0, bracket);
}

function mintVersionedEvidenceId(
  ledger: ReconciliationLedger,
  pageKey: string,
  logicalId: LogicalId,
  version: number,
  contentHash: string,
): EvidenceId {
  let id = `ev_${hash64(`${pageKey}\n${logicalId}\nv${version}\n${contentHash}`)}`;
  for (let n = 1; ledger.usedEvidenceIds.has(id); n++) {
    id = `ev_${hash64(`${pageKey}\n${logicalId}\nv${version}\n${contentHash}\n${n}`)}`;
  }
  ledger.usedEvidenceIds.add(id);
  return id as EvidenceId;
}

function ensureUniqueLogicalId(
  ledger: ReconciliationLedger,
  pageKey: string,
  candidate: LogicalId,
  activeLogicalIds: Set<string>,
): LogicalId {
  if (
    !activeLogicalIds.has(candidate) &&
    !ledger.usedLogicalIds.has(candidate) &&
    !ledger.tombstones.has(candidate)
  ) {
    activeLogicalIds.add(candidate);
    ledger.usedLogicalIds.add(candidate);
    return candidate;
  }
  let id: string = candidate;
  for (let n = 1; activeLogicalIds.has(id) || ledger.usedLogicalIds.has(id); n++) {
    id = `lg_${hash64(`${pageKey}\n${candidate}\nreconcile\n${n}`)}`;
  }
  activeLogicalIds.add(id);
  ledger.usedLogicalIds.add(id);
  return id as LogicalId;
}

function ensureUniqueEvidenceId(
  ledger: ReconciliationLedger,
  pageKey: string,
  candidate: EvidenceId,
  activeEvidenceIds: Set<string>,
): EvidenceId {
  if (!activeEvidenceIds.has(candidate) && !ledger.usedEvidenceIds.has(candidate)) {
    activeEvidenceIds.add(candidate);
    ledger.usedEvidenceIds.add(candidate);
    return candidate;
  }
  let id: string = candidate;
  for (let n = 1; activeEvidenceIds.has(id) || ledger.usedEvidenceIds.has(id); n++) {
    id = `ev_${hash64(`${pageKey}\n${candidate}\nreconcile\n${n}`)}`;
  }
  activeEvidenceIds.add(id);
  ledger.usedEvidenceIds.add(id);
  return id as EvidenceId;
}

/** Length of Longest Increasing Subsequence — finds items whose relative order stayed intact. */
function lisMask(indices: number[]): boolean[] {
  const n = indices.length;
  if (n === 0) return [];
  const tails: number[] = [];
  const tailIdx: number[] = [];
  const prev = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const val = indices[i] as number;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((tails[mid] as number) < val) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = val;
    tailIdx[lo] = i;
    if (lo > 0) prev[i] = tailIdx[lo - 1] ?? -1;
  }
  const inLis = new Array<boolean>(n).fill(false);
  let k = tailIdx[tails.length - 1] ?? -1;
  while (k >= 0) {
    inLis[k] = true;
    k = prev[k] ?? -1;
  }
  return inLis;
}

function jaccard<T>(a: Iterable<T>, b: Iterable<T>): number {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  let shared = 0;
  for (const item of sa) if (sb.has(item)) shared += 1;
  const union = sa.size + sb.size - shared;
  return union === 0 ? 0 : shared / union;
}

function recordQuote(record: DatasetRecord): string {
  return truncate(record.title ?? record.values.find((v) => v?.text)?.text ?? "", 160);
}

function rowQuote(row: TableRow): string {
  return truncate(row.cells.map((c) => c.text).join(" "), 160);
}

function recordTokens(record: DatasetRecord): Set<string> {
  const out = new Set<string>();
  for (const v of record.values) {
    if (!v?.text) continue;
    for (const token of v.text.toLowerCase().split(/\W+/)) if (token.length >= 2) out.add(token);
  }
  return out;
}

function blockStrongLinks(block: GraphBlock): string[] {
  switch (block.kind) {
    case "heading":
    case "paragraph":
      return block.links.map((l) => canonicalIdentity(l.url));
    case "quote":
      return [
        ...(block.cite ? [canonicalIdentity(block.cite)] : []),
        ...block.links.map((l) => canonicalIdentity(l.url)),
      ];
    case "image":
      return block.src ? [canonicalIdentity(block.src)] : [];
    default:
      return [];
  }
}

function blockTextLength(block: GraphBlock): number {
  switch (block.kind) {
    case "heading":
    case "paragraph":
    case "quote":
    case "code":
      return block.text.length;
    case "list":
      return block.items.reduce((n, i) => n + i.text.length + (i.term?.length ?? 0), 0);
    case "image":
      return (block.alt?.length ?? 0) + (block.caption?.length ?? 0);
    default:
      return 0;
  }
}

interface Counters {
  added: number;
  removed: number;
  changed: number;
  moved: number;
  unchanged: number;
  previouslyObserved: number;
  reappeared: number;
  newDatasets: number;
  duplicatesAvoided: number;
  recycledNodesDetected: number;
  ambiguousMatches: number;
}

const emptyCounters = (): Counters => ({
  added: 0,
  removed: 0,
  changed: 0,
  moved: 0,
  unchanged: 0,
  previouslyObserved: 0,
  reappeared: 0,
  newDatasets: 0,
  duplicatesAvoided: 0,
  recycledNodesDetected: 0,
  ambiguousMatches: 0,
});

/**
 * Incrementally reconciles a newly captured `PageGraphBody` against the previous reconciled
 * graph of the same page instance.
 *
 * Guarantees:
 *  - Stable `logicalId` continuity across edits, relocations, virtualized absence and reinsertion.
 *  - Immutable versioned `EvidenceId`s with monotonic `evidenceVersion` and `previousEvidenceId`.
 *  - Historical evidence preserved in bounded `historicalEvidence` (never silently overwritten).
 *  - Virtualized / recycled DOM nodes retain previously observed records without confusing
 *    viewport virtualization with deletion or generating duplicates on repeated scrolling.
 *  - Never infers identity from bare identical text alone; ambiguous matches and collisions are
 *    surfaced explicitly.
 */
export function reconcileGraphs(
  previous: PageGraph | PageGraphBody,
  next: PageGraphBody,
  options: ReconcileOptions = {},
): ReconcileResult {
  const ledger = options.ledger ?? createLedger(previous, options.prevMeta);
  const pageKey = `${next.source.pageInstanceId}|${next.source.canonicalUrl}`;
  const rev = next.source.captureRevision;
  const counters = emptyCounters();
  const newHistory: HistoricalEvidence[] = [];
  const activeLogicalIds = new Set<string>();
  const activeEvidenceIds = new Set<string>();
  const reasons = new Set<CaptureLimit>(next.coverage.reasons);

  const prevScroll = ledger.scroll ?? options.prevMeta?.scroll ?? null;
  const nextScroll = options.nextMeta?.scroll ?? null;
  const pageScrollDelta =
    prevScroll && nextScroll ? Math.abs(nextScroll.scrollTop - prevScroll.scrollTop) : 0;

  const prevMetaOf = (block: GraphBlock): BlockCaptureMeta | undefined =>
    options.prevMeta?.blocks.get(block.id);
  const nextMetaOf = (block: GraphBlock): BlockCaptureMeta | undefined =>
    options.nextMeta?.blocks.get(block.id);
  const prevScopeOf = (block: GraphBlock): string =>
    ledger.blockScopes.get(block.logicalId) ??
    prevMetaOf(block)?.scope ??
    scopeFromAddress(block.address);
  const nextScopeOf = (block: GraphBlock): string =>
    nextMetaOf(block)?.scope ?? scopeFromAddress(block.address);
  const prevOwnIdOf = (block: GraphBlock): string | null =>
    ledger.blockOwnIds.get(block.logicalId) ?? prevMetaOf(block)?.ownId ?? null;
  const nextOwnIdOf = (block: GraphBlock): string | null => nextMetaOf(block)?.ownId ?? null;

  const pushHistory = (entry: HistoricalEvidence) => {
    newHistory.push(entry);
    ledger.usedEvidenceIds.add(entry.evidenceId);
    ledger.usedLogicalIds.add(entry.logicalId);
  };

  // Partition previous and next blocks into datasets, tables, and ordinary blocks.
  const prevDatasets = previous.blocks.filter((b): b is DatasetBlock => b.kind === "dataset");
  const nextDatasets = next.blocks.filter((b): b is DatasetBlock => b.kind === "dataset");
  const prevTables = previous.blocks.filter((b): b is TableBlock => b.kind === "table");
  const nextTables = next.blocks.filter((b): b is TableBlock => b.kind === "table");
  const prevSimple = previous.blocks.filter((b) => b.kind !== "dataset" && b.kind !== "table");
  const nextSimple = next.blocks.filter((b) => b.kind !== "dataset" && b.kind !== "table");

  const reconciledByNextIndex = new Map<number, GraphBlock>();
  const nextIndexOf = new Map<GraphBlock, number>();
  next.blocks.forEach((b, idx) => {
    nextIndexOf.set(b, idx);
  });

  // ---------------- 1. Reconcile datasets ----------------
  const datasetMatches = matchDatasets(
    prevDatasets,
    nextDatasets,
    ledger,
    prevScopeOf,
    nextScopeOf,
    nextMetaOf,
  );
  const matchedPrevDatasets = new Set<DatasetBlock>();

  for (const { nextDs, prevDs, ambiguous } of datasetMatches) {
    const idx = nextIndexOf.get(nextDs) as number;
    const nMeta = nextMetaOf(nextDs);
    if (nMeta && nMeta.keyCollisions > 0) counters.ambiguousMatches += nMeta.keyCollisions;
    if (ambiguous) counters.ambiguousMatches += 1;

    if (!prevDs) {
      // Newly discovered dataset
      counters.newDatasets += 1;
      const cloned = cloneBlock(nextDs) as DatasetBlock;
      cloned.logicalId = ensureUniqueLogicalId(ledger, pageKey, cloned.logicalId, activeLogicalIds);
      cloned.id = ensureUniqueEvidenceId(ledger, pageKey, cloned.id, activeEvidenceIds);
      cloned.collectionAmbiguous = ambiguous;
      if (ambiguous) cloned.identityConfidence = "ambiguous";
      cloned.records = cloned.records.map((rec) => {
        const logicalId = ensureUniqueLogicalId(ledger, pageKey, rec.logicalId, activeLogicalIds);
        const id = ensureUniqueEvidenceId(ledger, pageKey, rec.id, activeEvidenceIds);
        recordVersion(ledger, logicalId, rec.evidenceVersion);
        counters.added += 1;
        return { ...rec, logicalId, id };
      });
      recordVersion(ledger, cloned.logicalId, cloned.evidenceVersion);
      reconciledByNextIndex.set(idx, cloned);
      continue;
    }

    matchedPrevDatasets.add(prevDs);
    const reconciled = reconcileDataset(
      prevDs,
      nextDs,
      previous.captureId,
      rev,
      pageKey,
      ledger,
      nMeta,
      pageScrollDelta,
      ambiguous,
      options.endOfContent ?? false,
      activeLogicalIds,
      activeEvidenceIds,
      counters,
      pushHistory,
      reasons,
    );
    reconciledByNextIndex.set(idx, reconciled);
  }

  // Handle unmatched previous datasets (disappeared from DOM).
  for (const prevDs of prevDatasets) {
    if (matchedPrevDatasets.has(prevDs)) continue;
    for (const rec of prevDs.records) {
      if (rec.presence !== "present") continue;
      counters.removed += 1;
      pushHistory({
        evidenceId: rec.id,
        logicalId: rec.logicalId,
        evidenceVersion: rec.evidenceVersion,
        previousEvidenceId: rec.previousEvidenceId,
        unit: "record",
        blockLogicalId: prevDs.logicalId,
        contentHash: rec.contentHash,
        captureId: previous.captureId,
        firstSeenRevision: rec.firstSeenRevision,
        lastSeenRevision: rec.lastSeenRevision,
        supersededAtRevision: rev,
        reason: "removed",
        quote: recordQuote(rec),
        url: rec.url,
      });
      ledger.tombstones.set(rec.logicalId, {
        logicalId: rec.logicalId,
        evidenceId: rec.id,
        evidenceVersion: rec.evidenceVersion,
        previousEvidenceId: rec.previousEvidenceId,
        firstSeenRevision: rec.firstSeenRevision,
        lastSeenRevision: rec.lastSeenRevision,
        removedAtRevision: rev,
        unit: "record",
        blockLogicalId: prevDs.logicalId,
        kind: "dataset",
        scope: prevScopeOf(prevDs),
        ownId: null,
        key: rec.key,
        keySource: rec.keySource,
        canonicalUrl: rec.url ? canonicalIdentity(rec.url) : null,
        posInSet: rec.posInSet,
        contentHash: rec.contentHash,
      });
    }
  }

  // ---------------- 2. Reconcile tables ----------------
  const tableMatches = matchTables(
    prevTables,
    nextTables,
    prevScopeOf,
    nextScopeOf,
    prevMetaOf,
    nextMetaOf,
  );
  const matchedPrevTables = new Set<TableBlock>();

  for (const { nextTable, prevTable, ambiguous } of tableMatches) {
    const idx = nextIndexOf.get(nextTable) as number;
    if (ambiguous) counters.ambiguousMatches += 1;
    if (!prevTable) {
      const cloned = cloneBlock(nextTable) as TableBlock;
      cloned.logicalId = ensureUniqueLogicalId(ledger, pageKey, cloned.logicalId, activeLogicalIds);
      cloned.id = ensureUniqueEvidenceId(ledger, pageKey, cloned.id, activeEvidenceIds);
      if (ambiguous) cloned.identityConfidence = "ambiguous";
      cloned.rows = cloned.rows.map((row) => {
        const logicalId = ensureUniqueLogicalId(ledger, pageKey, row.logicalId, activeLogicalIds);
        const id = ensureUniqueEvidenceId(ledger, pageKey, row.id, activeEvidenceIds);
        recordVersion(ledger, logicalId, row.evidenceVersion);
        counters.added += 1;
        return { ...row, logicalId, id };
      });
      recordVersion(ledger, cloned.logicalId, cloned.evidenceVersion);
      reconciledByNextIndex.set(idx, cloned);
      continue;
    }
    matchedPrevTables.add(prevTable);
    const reconciled = reconcileTable(
      prevTable,
      nextTable,
      previous.captureId,
      rev,
      pageKey,
      ledger,
      ambiguous,
      activeLogicalIds,
      activeEvidenceIds,
      counters,
      pushHistory,
    );
    reconciledByNextIndex.set(idx, reconciled);
  }

  for (const prevTable of prevTables) {
    if (matchedPrevTables.has(prevTable)) continue;
    for (const row of prevTable.rows) {
      counters.removed += 1;
      pushHistory({
        evidenceId: row.id,
        logicalId: row.logicalId,
        evidenceVersion: row.evidenceVersion,
        previousEvidenceId: row.previousEvidenceId,
        unit: "table-row",
        blockLogicalId: prevTable.logicalId,
        contentHash: row.contentHash,
        captureId: previous.captureId,
        firstSeenRevision: row.firstSeenRevision,
        lastSeenRevision: row.lastSeenRevision,
        supersededAtRevision: rev,
        reason: "removed",
        quote: rowQuote(row),
        url: null,
      });
    }
  }

  // ---------------- 3. Reconcile ordinary blocks ----------------
  reconcileSimpleBlocks(
    prevSimple,
    nextSimple,
    previous.captureId,
    rev,
    pageKey,
    ledger,
    prevScopeOf,
    nextScopeOf,
    prevOwnIdOf,
    nextOwnIdOf,
    nextIndexOf,
    reconciledByNextIndex,
    activeLogicalIds,
    activeEvidenceIds,
    counters,
    pushHistory,
  );

  // Assemble reconciled blocks in document order and recompute block-level duplicateOf.
  const reconciledBlocks: GraphBlock[] = [];
  const firstByContent = new Map<string, EvidenceId>();
  const oldHeadingIdToNew = new Map<string, EvidenceId>();

  for (let i = 0; i < next.blocks.length; i++) {
    const rawBlock = next.blocks[i];
    const block = reconciledByNextIndex.get(i);
    if (!block || !rawBlock) continue;
    block.order = reconciledBlocks.length;
    const dupKey = `${block.kind}:${block.contentHash}`;
    const first = firstByContent.get(dupKey) ?? null;
    block.duplicateOf = first;
    if (!first) firstByContent.set(dupKey, block.id);
    if (rawBlock.kind === "heading" && block.kind === "heading" && rawBlock.id !== block.id) {
      oldHeadingIdToNew.set(rawBlock.id, block.id);
    }
    reconciledBlocks.push(block);
  }

  // Keep section headingId references pointing at the reconciled heading evidence ids.
  const sections = next.sections.map((section) => ({
    ...section,
    headingId: oldHeadingIdToNew.get(section.headingId) ?? section.headingId,
  }));

  // Merge historical evidence within approved memory bounds.
  const combinedHistory = [...previous.historicalEvidence, ...newHistory];
  let truncatedHistory = previous.truncatedHistory;
  let historicalEvidence = combinedHistory;
  if (combinedHistory.length > reconciliationLimits.maxHistoricalEvidence) {
    const overflow = combinedHistory.length - reconciliationLimits.maxHistoricalEvidence;
    truncatedHistory += overflow;
    historicalEvidence = combinedHistory.slice(overflow);
    reasons.add("history-bound");
  }

  // Check virtualized completeness across reconciled datasets.
  const hasIncompleteVirtual = reconciledBlocks.some(
    (b) =>
      b.kind === "dataset" &&
      b.virtualized &&
      !options.endOfContent &&
      (b.declaredTotalRecords === null || b.records.length < b.declaredTotalRecords),
  );
  if (hasIncompleteVirtual) reasons.add("virtualized");
  else if (options.endOfContent) reasons.delete("virtualized");

  const counts = countBlocks(reconciledBlocks, next.navigation.length, sections.length);
  const reconciledGraph: PageGraphBody = {
    ...next,
    sections,
    blocks: reconciledBlocks,
    pageType: classifyPage(reconciledBlocks),
    historicalEvidence,
    truncatedHistory,
    coverage: {
      ...next.coverage,
      status: reasons.size > 0 ? "partial" : "complete",
      reasons: [...reasons],
      counts,
    },
  };

  // Refresh ledger for the next revision.
  updateLedgerAfterReconcile(ledger, reconciledGraph, next.blocks, options.nextMeta);

  const changes: GraphChanges = {
    previousCaptureId: previous.captureId,
    previousRevision: previous.source.captureRevision,
    added: counters.added,
    removed: counters.removed,
    changed: counters.changed,
    moved: counters.moved,
    unchanged: counters.unchanged,
    previouslyObserved: counters.previouslyObserved,
    reappeared: counters.reappeared,
    newDatasets: counters.newDatasets,
    duplicatesAvoided: counters.duplicatesAvoided,
    recycledNodesDetected: counters.recycledNodesDetected,
    ambiguousMatches: counters.ambiguousMatches,
    captureMode: options.captureMode ?? "full",
  };

  return { graph: reconciledGraph, changes, ledger };
}

function updateLedgerAfterReconcile(
  ledger: ReconciliationLedger,
  reconciled: PageGraphBody,
  freshBlocks: GraphBlock[],
  nextMeta?: BuildMetadata,
): void {
  if (nextMeta?.scroll) ledger.scroll = nextMeta.scroll;
  ledger.targetTokens.clear();
  for (let i = 0; i < reconciled.blocks.length; i++) {
    const block = reconciled.blocks[i];
    const fresh = freshBlocks[i];
    if (!block) continue;
    const fMeta = fresh ? nextMeta?.blocks.get(fresh.id) : undefined;
    const scope = fMeta?.scope ?? scopeFromAddress(block.address);
    ledger.blockScopes.set(block.logicalId, scope);
    if (fMeta) {
      ledger.blockOwnIds.set(block.logicalId, fMeta.ownId);
      if (fMeta.targetToken) {
        ledger.targetTokens.set(fMeta.targetToken, {
          blockLogicalId: block.logicalId,
          kind: block.kind,
          region: block.region,
          sectionId: block.sectionId,
          scope,
          address: block.address,
        });
      }
    }
    if (block.kind === "dataset") {
      const existing = ledger.datasets.get(block.logicalId);
      const recordOffsets = new Map<LogicalId, number | null>(existing?.recordOffsets);
      const recordSlotKeys = new Map<LogicalId, string | null>(existing?.recordSlotKeys);
      const presentRecords = block.records.filter((r) => r.presence === "present");
      if (fMeta && fMeta.records.length === presentRecords.length) {
        presentRecords.forEach((rec, idx) => {
          const rMeta = fMeta.records[idx];
          recordOffsets.set(rec.logicalId, rMeta?.virtualOffset ?? null);
          recordSlotKeys.set(rec.logicalId, rMeta?.slotKey ?? null);
        });
      }
      ledger.datasets.set(block.logicalId, {
        scroll: fMeta?.virtualization
          ? {
              scrollTop: fMeta.virtualization.scrollTop,
              scrollHeight: fMeta.virtualization.scrollHeight,
              clientHeight: fMeta.virtualization.clientHeight,
            }
          : (existing?.scroll ?? null),
        containerId: fMeta?.containerId ?? existing?.containerId ?? null,
        containerSignature: fMeta?.containerSignature ?? existing?.containerSignature ?? null,
        signature: fMeta?.signature ?? existing?.signature ?? null,
        slotRecyclingDetected: existing?.slotRecyclingDetected ?? false,
        recordOffsets,
        recordSlotKeys,
      });
    }
  }
  boundLedger(ledger);
}

// =========================================================================
// Dataset matching and record-level reconciliation (with virtualization)
// =========================================================================

function matchDatasets(
  prevDatasets: DatasetBlock[],
  nextDatasets: DatasetBlock[],
  ledger: ReconciliationLedger,
  prevScopeOf: (b: GraphBlock) => string,
  nextScopeOf: (b: GraphBlock) => string,
  nextMetaOf: (b: GraphBlock) => BlockCaptureMeta | undefined,
): { nextDs: DatasetBlock; prevDs: DatasetBlock | null; ambiguous: boolean }[] {
  const results: { nextDs: DatasetBlock; prevDs: DatasetBlock | null; ambiguous: boolean }[] = [];
  const usedPrev = new Set<DatasetBlock>();

  const strongKeysOf = (ds: DatasetBlock) =>
    new Set(
      ds.records
        .filter((r) => r.keySource === "attribute" || r.keySource === "link")
        .map((r) => `${r.keySource}:${r.key}`),
    );

  // Score every (next, prev) pair.
  const scorePair = (nextDs: DatasetBlock, prevDs: DatasetBlock): number => {
    const nMeta = nextMetaOf(nextDs);
    const pMem = ledger.datasets.get(prevDs.logicalId);
    const nCid = nMeta?.containerId ?? null;
    const pCid = pMem?.containerId ?? null;
    if (nCid && pCid && nCid === pCid) return 1000;
    if (nextDs.region !== prevDs.region) return 0;

    let score = 0;
    const sameScope = nextScopeOf(nextDs) === prevScopeOf(prevDs);
    if (sameScope) score += 30;

    const fieldOverlap = jaccard(
      nextDs.fields.map((f) => f.key),
      prevDs.fields.map((f) => f.key),
    );
    score += fieldOverlap * 40;

    if (
      nMeta?.containerSignature &&
      pMem?.containerSignature &&
      nMeta.containerSignature === pMem.containerSignature
    ) {
      score += 20;
    }
    if (nMeta?.signature && pMem?.signature && nMeta.signature === pMem.signature) {
      score += 15;
    }

    // Shared strong record keys or links are strong evidence of the same collection.
    const nextStrong = strongKeysOf(nextDs);
    const prevStrong = strongKeysOf(prevDs);
    let sharedStrong = 0;
    for (const k of nextStrong) if (prevStrong.has(k)) sharedStrong += 1;
    if (sharedStrong > 0) score += Math.min(50, 25 + sharedStrong * 5);

    // Minimum structural compatibility threshold so unrelated datasets don't merge.
    if (
      fieldOverlap < 0.35 &&
      sharedStrong === 0 &&
      !(sameScope && nMeta?.signature === pMem?.signature)
    ) {
      return 0;
    }
    return score;
  };

  for (const nextDs of nextDatasets) {
    const candidates = prevDatasets
      .filter((p) => !usedPrev.has(p))
      .map((prevDs) => ({ prevDs, score: scorePair(nextDs, prevDs) }))
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score);

    const best = candidates[0];
    if (!best) {
      results.push({ nextDs, prevDs: null, ambiguous: false });
      continue;
    }
    const tied = candidates.filter((c) => Math.abs(c.score - best.score) < 0.01);
    const ambiguous = tied.length > 1 && best.score < 1000;
    usedPrev.add(best.prevDs);
    results.push({ nextDs, prevDs: best.prevDs, ambiguous });
  }

  return results;
}

function reconcileDataset(
  prevDs: DatasetBlock,
  nextDs: DatasetBlock,
  previousCaptureId: string,
  rev: number,
  pageKey: string,
  ledger: ReconciliationLedger,
  nextMeta: BlockCaptureMeta | undefined,
  pageScrollDelta: number,
  collectionAmbiguous: boolean,
  endOfContent: boolean,
  activeLogicalIds: Set<string>,
  activeEvidenceIds: Set<string>,
  counters: Counters,
  pushHistory: (entry: HistoricalEvidence) => void,
  reasons: Set<CaptureLimit>,
): DatasetBlock {
  const dsLogicalId = prevDs.logicalId;
  activeLogicalIds.add(dsLogicalId);
  ledger.usedLogicalIds.add(dsLogicalId);

  const dsMem = ledger.datasets.get(dsLogicalId);
  const prevVirtScroll = dsMem?.scroll ?? null;
  const nextVirt: RawVirtualizationSignals | null = nextMeta?.virtualization ?? null;
  const containerScrollDelta =
    prevVirtScroll && nextVirt ? Math.abs(nextVirt.scrollTop - prevVirtScroll.scrollTop) : 0;
  const scrollMoved = containerScrollDelta > 4 || pageScrollDelta > 4;

  // Merge fields schema so previously-observed records retain aligned field columns.
  const mergedFields = [...nextDs.fields];
  const fieldIndexByKey = new Map(mergedFields.map((f, i) => [f.key, i]));
  for (const prevField of prevDs.fields) {
    if (
      !fieldIndexByKey.has(prevField.key) &&
      mergedFields.length < captureLimits.maxRecordFields
    ) {
      fieldIndexByKey.set(prevField.key, mergedFields.length);
      mergedFields.push({ ...prevField });
    }
  }
  const remapPrevValues = (values: DatasetRecord["values"]): DatasetRecord["values"] => {
    const out: DatasetRecord["values"] = new Array(mergedFields.length).fill(null);
    prevDs.fields.forEach((f, oldIdx) => {
      const target = fieldIndexByKey.get(f.key);
      if (target !== undefined) out[target] = values[oldIdx] ?? null;
    });
    return out;
  };
  const remapNextValues = (values: DatasetRecord["values"]): DatasetRecord["values"] => {
    const out: DatasetRecord["values"] = new Array(mergedFields.length).fill(null);
    nextDs.fields.forEach((f, oldIdx) => {
      const target = fieldIndexByKey.get(f.key);
      if (target !== undefined) out[target] = values[oldIdx] ?? null;
    });
    return out;
  };

  // Build lookups over previous records (present + previously-observed) and tombstones for this dataset.
  const prevRecords = prevDs.records;
  const prevByAttr = new Map<string, DatasetRecord>();
  const prevByLink = new Map<string, DatasetRecord[]>();
  const prevByPos = new Map<number, DatasetRecord>();
  const prevByHash = new Map<string, DatasetRecord[]>();
  const prevPresentIndex = new Map<LogicalId, number>();

  let presentOrd = 0;
  for (const rec of prevRecords) {
    if (rec.presence === "present") {
      prevPresentIndex.set(rec.logicalId, presentOrd++);
    }
    if (rec.keySource === "attribute") prevByAttr.set(rec.key, rec);
    if (rec.url) {
      const canon = canonicalIdentity(rec.url);
      prevByLink.set(canon, [...(prevByLink.get(canon) ?? []), rec]);
    }
    if (rec.posInSet !== null) prevByPos.set(rec.posInSet, rec);
    prevByHash.set(rec.contentHash, [...(prevByHash.get(rec.contentHash) ?? []), rec]);
  }

  const dsTombstones = [...ledger.tombstones.values()].filter(
    (t) => t.unit === "record" && t.blockLogicalId === dsLogicalId,
  );
  const tombByAttr = new Map<string, TombstoneEntry>();
  const tombByLink = new Map<string, TombstoneEntry[]>();
  const tombByPos = new Map<number, TombstoneEntry>();
  const tombByHash = new Map<string, TombstoneEntry[]>();
  for (const t of dsTombstones) {
    if (t.keySource === "attribute" && t.key) tombByAttr.set(t.key, t);
    if (t.canonicalUrl)
      tombByLink.set(t.canonicalUrl, [...(tombByLink.get(t.canonicalUrl) ?? []), t]);
    if (t.posInSet !== null) tombByPos.set(t.posInSet, t);
    tombByHash.set(t.contentHash, [...(tombByHash.get(t.contentHash) ?? []), t]);
  }

  // ---------- Step 0: Detect recycled DOM node slots ----------
  const incomingLinks = nextDs.records.map((r) => (r.url ? canonicalIdentity(r.url) : null));
  const incomingLinkCounts = new Map<string, number>();
  for (const link of incomingLinks) {
    if (link) incomingLinkCounts.set(link, (incomingLinkCounts.get(link) ?? 0) + 1);
  }
  const incomingPosCounts = new Map<number, number>();
  for (const rec of nextDs.records) {
    if (rec.posInSet !== null) {
      incomingPosCounts.set(rec.posInSet, (incomingPosCounts.get(rec.posInSet) ?? 0) + 1);
    }
  }

  const recycledAttrIndices = new Set<number>();
  const containerLooksVirtualized = Boolean(prevDs.virtualized || nextVirt?.detected);

  // Check whether attribute keys behave like recycled DOM slots rather than record identities.
  let attrMatchesWithCompleteReplacement = 0;
  let totalAttrMatches = 0;
  const candidateSlotReplacements: number[] = [];

  nextDs.records.forEach((rec, i) => {
    if (rec.keySource !== "attribute") return;
    const prevSameAttr = prevByAttr.get(rec.key);
    if (!prevSameAttr) return;
    totalAttrMatches += 1;
    const canonLink = incomingLinks[i] ?? null;
    const prevLink = prevSameAttr.url ? canonicalIdentity(prevSameAttr.url) : null;

    // Signal A: Incoming record's unique URL or non-trivial content already belongs to a DIFFERENT record!
    if (canonLink && (incomingLinkCounts.get(canonLink) ?? 0) === 1) {
      const ownerByLink = prevByLink.get(canonLink)?.[0];
      if (ownerByLink && ownerByLink.logicalId !== prevSameAttr.logicalId) {
        recycledAttrIndices.add(i);
        return;
      }
    }
    if (rec.contentHash !== prevSameAttr.contentHash) {
      const sameHashOwners = prevByHash.get(rec.contentHash) ?? [];
      if (
        sameHashOwners.length === 1 &&
        sameHashOwners[0] &&
        sameHashOwners[0].logicalId !== prevSameAttr.logicalId
      ) {
        recycledAttrIndices.add(i);
        return;
      }
    }

    // Signal B: Virtual offset or posInSet shifted AND URL/title/tokens completely changed.
    const nextOffset = nextMeta?.records[i]?.virtualOffset ?? null;
    const prevOffset = dsMem?.recordOffsets.get(prevSameAttr.logicalId) ?? null;
    const offsetChanged =
      nextOffset !== null && prevOffset !== null && Math.abs(nextOffset - prevOffset) >= 8;
    const posChanged =
      rec.posInSet !== null &&
      prevSameAttr.posInSet !== null &&
      rec.posInSet !== prevSameAttr.posInSet;
    const linkChanged = Boolean(canonLink && prevLink && canonLink !== prevLink);
    const titleChanged = Boolean(
      rec.title && prevSameAttr.title && rec.title !== prevSameAttr.title,
    );
    const tokenSim = jaccard(recordTokens(rec), recordTokens(prevSameAttr));

    if ((offsetChanged || posChanged) && (linkChanged || (titleChanged && tokenSim < 0.25))) {
      recycledAttrIndices.add(i);
      return;
    }

    if (
      (linkChanged || (titleChanged && tokenSim < 0.2)) &&
      (containerLooksVirtualized || scrollMoved)
    ) {
      attrMatchesWithCompleteReplacement += 1;
      candidateSlotReplacements.push(i);
    }
  });

  // If multiple sibling attribute keys in a scrolled/virtualized container simultaneously replaced
  // their entire record content/URL, those keys are DOM slot IDs, not logical record IDs.
  if (
    attrMatchesWithCompleteReplacement >= 2 ||
    (attrMatchesWithCompleteReplacement >= 1 &&
      totalAttrMatches > 0 &&
      attrMatchesWithCompleteReplacement === totalAttrMatches &&
      (containerLooksVirtualized || scrollMoved))
  ) {
    for (const idx of candidateSlotReplacements) recycledAttrIndices.add(idx);
  }
  if (recycledAttrIndices.size > 0) {
    counters.recycledNodesDetected += recycledAttrIndices.size;
  }

  // Once slot recycling has been observed in this dataset, treat all DOM-id-derived slot keys
  // across the dataset as pool slots rather than logical record identities so later scroll steps
  // and scroll-back never overwrite records that previously occupied the same DOM slot.
  const slotRecyclingActive = Boolean(dsMem?.slotRecyclingDetected) || recycledAttrIndices.size > 0;
  if (slotRecyclingActive) {
    if (dsMem) dsMem.slotRecyclingDetected = true;
    else {
      ledger.datasets.set(dsLogicalId, {
        scroll: null,
        containerId: nextMeta?.containerId ?? null,
        containerSignature: nextMeta?.containerSignature ?? null,
        signature: nextMeta?.signature ?? null,
        slotRecyclingDetected: true,
        recordOffsets: new Map(),
        recordSlotKeys: new Map(),
      });
    }
    nextDs.records.forEach((rec, i) => {
      if (rec.keySource !== "attribute") return;
      const rSlot = nextMeta?.records[i]?.slotKey;
      // Demote keys that came from DOM id slots (or all attribute keys when no separate slotKey metadata exists).
      if (rSlot === undefined || rSlot === null || rSlot === rec.key) {
        recycledAttrIndices.add(i);
      }
    });
  }

  // Re-key recycled incoming records so they don't carry misleading slot keys.
  const effectiveRecords = nextDs.records.map((rec, i): DatasetRecord => {
    if (!recycledAttrIndices.has(i)) return rec;
    const canonLink = incomingLinks[i] ?? null;
    if (canonLink && (incomingLinkCounts.get(canonLink) ?? 0) === 1) {
      return {
        ...rec,
        key: canonLink,
        keySource: "link",
        identityStrategy: "link",
        identityConfidence: "strong",
      };
    }
    if (rec.posInSet !== null && (incomingPosCounts.get(rec.posInSet) ?? 0) === 1) {
      return {
        ...rec,
        key: `pos:${rec.posInSet}`,
        keySource: "pos-in-set",
        identityStrategy: "pos-in-set",
        identityConfidence: "structural",
      };
    }
    return {
      ...rec,
      key: `${rec.contentHash}:1`,
      keySource: "content",
      identityStrategy: "content-scoped",
      identityConfidence: "structural",
    };
  });

  // Multi-pass matching of incoming records against previous records & tombstones.
  const matchedPrev = new Set<LogicalId>();
  const matchedTomb = new Set<LogicalId>();
  interface MatchInfo {
    kind: "prev" | "tombstone";
    prev?: DatasetRecord;
    tomb?: TombstoneEntry;
    strategy: IdentityStrategy;
    confidence: IdentityConfidence;
    edited: boolean;
  }
  const matches = new Array<MatchInfo | null>(effectiveRecords.length).fill(null);

  const takePrev = (rec: DatasetRecord | undefined): rec is DatasetRecord => {
    if (!rec || matchedPrev.has(rec.logicalId)) return false;
    matchedPrev.add(rec.logicalId);
    return true;
  };
  const takeTomb = (t: TombstoneEntry | undefined): t is TombstoneEntry => {
    if (!t || matchedTomb.has(t.logicalId)) return false;
    matchedTomb.add(t.logicalId);
    return true;
  };

  // Pass 1: Strong attribute key (non-recycled).
  effectiveRecords.forEach((rec, i) => {
    if (rec.keySource !== "attribute") return;
    const prev = prevByAttr.get(rec.key);
    if (takePrev(prev)) {
      matches[i] = {
        kind: "prev",
        prev,
        strategy: "attribute",
        confidence: "strong",
        edited: prev.contentHash !== rec.contentHash,
      };
      return;
    }
    const tomb = tombByAttr.get(rec.key);
    if (takeTomb(tomb)) {
      matches[i] = {
        kind: "tombstone",
        tomb,
        strategy: "attribute",
        confidence: "strong",
        edited: tomb.contentHash !== rec.contentHash,
      };
    }
  });

  // Pass 2: Unique canonical primary link URL.
  effectiveRecords.forEach((rec, i) => {
    if (matches[i]) return;
    const link = incomingLinks[i] ?? null;
    if (!link || (incomingLinkCounts.get(link) ?? 0) !== 1) return;
    const prevList = (prevByLink.get(link) ?? []).filter((p) => !matchedPrev.has(p.logicalId));
    if (prevList.length === 1 && takePrev(prevList[0])) {
      matches[i] = {
        kind: "prev",
        prev: prevList[0],
        strategy: "link",
        confidence: "strong",
        edited: prevList[0].contentHash !== rec.contentHash,
      };
      return;
    }
    if (prevList.length > 1) counters.ambiguousMatches += 1;
    const tombList = (tombByLink.get(link) ?? []).filter((t) => !matchedTomb.has(t.logicalId));
    if (tombList.length === 1 && takeTomb(tombList[0])) {
      matches[i] = {
        kind: "tombstone",
        tomb: tombList[0],
        strategy: "link",
        confidence: "strong",
        edited: tombList[0].contentHash !== rec.contentHash,
      };
    }
  });

  // Pass 3: Unique logical posInSet (aria-posinset / aria-rowindex / data-index).
  effectiveRecords.forEach((rec, i) => {
    if (matches[i] || rec.posInSet === null) return;
    if ((incomingPosCounts.get(rec.posInSet) ?? 0) !== 1) return;
    const prev = prevByPos.get(rec.posInSet);
    if (takePrev(prev)) {
      matches[i] = {
        kind: "prev",
        prev,
        strategy: "pos-in-set",
        confidence: "structural",
        edited: prev.contentHash !== rec.contentHash,
      };
      return;
    }
    const tomb = tombByPos.get(rec.posInSet);
    if (takeTomb(tomb)) {
      matches[i] = {
        kind: "tombstone",
        tomb,
        strategy: "pos-in-set",
        confidence: "structural",
        edited: tomb.contentHash !== rec.contentHash,
      };
    }
  });

  // Pass 4: Exact structured contentHash within the SAME dataset (1-to-1 in occurrence order,
  // never merging separate duplicate items).
  effectiveRecords.forEach((rec, i) => {
    if (matches[i]) return;
    const prevList = (prevByHash.get(rec.contentHash) ?? []).filter(
      (p) => !matchedPrev.has(p.logicalId),
    );
    if (prevList.length > 0 && takePrev(prevList[0])) {
      const ambiguous = prevList.length > 1;
      if (ambiguous) counters.ambiguousMatches += 1;
      matches[i] = {
        kind: "prev",
        prev: prevList[0],
        strategy: "content-scoped",
        confidence: ambiguous ? "ambiguous" : "structural",
        edited: false,
      };
      return;
    }
    const tombList = (tombByHash.get(rec.contentHash) ?? []).filter(
      (t) => !matchedTomb.has(t.logicalId),
    );
    if (tombList.length === 1 && takeTomb(tombList[0])) {
      matches[i] = {
        kind: "tombstone",
        tomb: tombList[0],
        strategy: "content-scoped",
        confidence: "structural",
        edited: false,
      };
    }
  });

  // Pass 5: In-place edit for keyless records at the same position/offset with field continuity
  // (never for recycled slots and never when fields are completely disjoint).
  const prevPresentList = prevRecords.filter((r) => r.presence === "present");
  effectiveRecords.forEach((rec, i) => {
    if (matches[i] || recycledAttrIndices.has(i)) return;
    if (rec.keySource === "attribute" || rec.keySource === "link") return;
    const candidate = prevPresentList[i];
    if (!candidate || matchedPrev.has(candidate.logicalId)) return;
    if (candidate.keySource === "attribute" || candidate.keySource === "link") return;
    const nextOffset = nextMeta?.records[i]?.virtualOffset ?? null;
    const prevOffset = dsMem?.recordOffsets.get(candidate.logicalId) ?? null;
    if (nextOffset !== null && prevOffset !== null && Math.abs(nextOffset - prevOffset) >= 8) {
      return;
    }
    const sameTitle = Boolean(rec.title && candidate.title && rec.title === candidate.title);
    const sim = jaccard(recordTokens(rec), recordTokens(candidate));
    const singleEditInSameSize =
      !containerLooksVirtualized &&
      !scrollMoved &&
      prevPresentList.length === effectiveRecords.length &&
      sim >= 0.25;
    if (sameTitle || sim >= 0.45 || singleEditInSameSize) {
      if (takePrev(candidate)) {
        matches[i] = {
          kind: "prev",
          prev: candidate,
          strategy: "position",
          confidence: sameTitle || sim >= 0.5 ? "structural" : "ambiguous",
          edited: true,
        };
        if (!sameTitle && sim < 0.5) counters.ambiguousMatches += 1;
      }
    }
  });

  // Compute LIS over surviving previously-present records to detect genuine reorderings (moved).
  const survivingPairs: { nextIdx: number; prevOrd: number }[] = [];
  matches.forEach((m, nextIdx) => {
    if (m?.kind === "prev" && m.prev && m.prev.presence === "present") {
      const ord = prevPresentIndex.get(m.prev.logicalId);
      if (ord !== undefined) survivingPairs.push({ nextIdx, prevOrd: ord });
    }
  });
  const lis = lisMask(survivingPairs.map((p) => p.prevOrd));
  const movedNextIndices = new Set<number>();
  survivingPairs.forEach((pair, k) => {
    if (!lis[k]) movedNextIndices.add(pair.nextIdx);
  });

  // Build reconciled present records.
  let newAddedInDataset = 0;
  const presentOut: DatasetRecord[] = effectiveRecords.map((rec, i): DatasetRecord => {
    const m = matches[i];
    const values = remapNextValues(rec.values);
    if (m?.kind === "prev" && m.prev) {
      const prev = m.prev;
      const wasAbsent = prev.presence === "previously-observed";
      activeLogicalIds.add(prev.logicalId);
      ledger.usedLogicalIds.add(prev.logicalId);
      if (wasAbsent) {
        counters.reappeared += 1;
        counters.duplicatesAvoided += 1;
      }
      if (m.edited) {
        const nextVersion =
          Math.max(prev.evidenceVersion, ledger.versionCounters.get(prev.logicalId) ?? 0) + 1;
        recordVersion(ledger, prev.logicalId, nextVersion);
        const newId = mintVersionedEvidenceId(
          ledger,
          pageKey,
          prev.logicalId,
          nextVersion,
          rec.contentHash,
        );
        activeEvidenceIds.add(newId);
        pushHistory({
          evidenceId: prev.id,
          logicalId: prev.logicalId,
          evidenceVersion: prev.evidenceVersion,
          previousEvidenceId: prev.previousEvidenceId,
          unit: "record",
          blockLogicalId: dsLogicalId,
          contentHash: prev.contentHash,
          captureId: previousCaptureId,
          firstSeenRevision: prev.firstSeenRevision,
          lastSeenRevision: prev.lastSeenRevision,
          supersededAtRevision: rev,
          reason: "updated",
          quote: recordQuote(prev),
          url: prev.url,
        });
        counters.changed += 1;
        return {
          ...rec,
          id: newId,
          logicalId: prev.logicalId,
          evidenceVersion: nextVersion,
          previousEvidenceId: prev.id,
          firstSeenRevision: prev.firstSeenRevision,
          lastSeenRevision: rev,
          presence: "present",
          identityStrategy: m.strategy,
          identityConfidence: m.confidence,
          values,
        };
      }
      activeEvidenceIds.add(prev.id);
      ledger.usedEvidenceIds.add(prev.id);
      if (!wasAbsent) {
        if (movedNextIndices.has(i)) counters.moved += 1;
        else counters.unchanged += 1;
      }
      return {
        ...rec,
        id: prev.id,
        logicalId: prev.logicalId,
        evidenceVersion: prev.evidenceVersion,
        previousEvidenceId: prev.previousEvidenceId,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: rev,
        presence: "present",
        identityStrategy: m.strategy,
        identityConfidence: m.confidence,
        values,
      };
    }

    if (m?.kind === "tombstone" && m.tomb) {
      const tomb = m.tomb;
      ledger.tombstones.delete(tomb.logicalId);
      activeLogicalIds.add(tomb.logicalId);
      ledger.usedLogicalIds.add(tomb.logicalId);
      counters.reappeared += 1;
      counters.duplicatesAvoided += 1;
      if (m.edited) {
        const nextVersion =
          Math.max(tomb.evidenceVersion, ledger.versionCounters.get(tomb.logicalId) ?? 0) + 1;
        recordVersion(ledger, tomb.logicalId, nextVersion);
        const newId = mintVersionedEvidenceId(
          ledger,
          pageKey,
          tomb.logicalId,
          nextVersion,
          rec.contentHash,
        );
        activeEvidenceIds.add(newId);
        counters.changed += 1;
        return {
          ...rec,
          id: newId,
          logicalId: tomb.logicalId,
          evidenceVersion: nextVersion,
          previousEvidenceId: tomb.evidenceId,
          firstSeenRevision: tomb.firstSeenRevision,
          lastSeenRevision: rev,
          presence: "present",
          identityStrategy: m.strategy,
          identityConfidence: m.confidence,
          values,
        };
      }
      activeEvidenceIds.add(tomb.evidenceId);
      return {
        ...rec,
        id: tomb.evidenceId,
        logicalId: tomb.logicalId,
        evidenceVersion: tomb.evidenceVersion,
        previousEvidenceId: tomb.previousEvidenceId,
        firstSeenRevision: tomb.firstSeenRevision,
        lastSeenRevision: rev,
        presence: "present",
        identityStrategy: m.strategy,
        identityConfidence: m.confidence,
        values,
      };
    }

    // Brand new logical record
    newAddedInDataset += 1;
    counters.added += 1;
    const logicalId = ensureUniqueLogicalId(ledger, pageKey, rec.logicalId, activeLogicalIds);
    const id = ensureUniqueEvidenceId(ledger, pageKey, rec.id, activeEvidenceIds);
    recordVersion(ledger, logicalId, 1);
    return {
      ...rec,
      id,
      logicalId,
      evidenceVersion: 1,
      previousEvidenceId: null,
      firstSeenRevision: rev,
      lastSeenRevision: rev,
      presence: "present",
      values,
    };
  });

  // ---------- Step 6: Classify unmatched previous records (virtualized-out vs removed) ----------
  const survivingPrevOrds = survivingPairs.map((p) => p.prevOrd);
  const minSurvivingOrd =
    survivingPrevOrds.length > 0 ? Math.min(...survivingPrevOrds) : Number.POSITIVE_INFINITY;
  const maxSurvivingOrd = survivingPrevOrds.length > 0 ? Math.max(...survivingPrevOrds) : -1;

  // Dynamic windowing detection: scroll moved AND edge items vanished while opposite-end items arrived.
  const unmatchedPrevPresent = prevRecords.filter(
    (r) => r.presence === "present" && !matchedPrev.has(r.logicalId),
  );
  const dynamicWindowShift =
    scrollMoved && unmatchedPrevPresent.length > 0 && newAddedInDataset > 0;
  const isVirtualized =
    containerLooksVirtualized || recycledAttrIndices.size > 0 || dynamicWindowShift;

  const retainedBefore: DatasetRecord[] = [];
  const retainedAfter: DatasetRecord[] = [];
  const unmatchedStartPivot =
    survivingPrevOrds.length > 0 ? minSurvivingOrd : prevPresentList.length;

  let prevCursor = 0;
  let newlyMarkedAbsent = 0;
  for (const prev of prevRecords) {
    const idxInPrev = prevCursor++;
    if (matchedPrev.has(prev.logicalId)) continue;

    if (prev.presence === "previously-observed") {
      activeLogicalIds.add(prev.logicalId);
      activeEvidenceIds.add(prev.id);
      const retained: DatasetRecord = { ...prev, values: remapPrevValues(prev.values) };
      if (idxInPrev <= unmatchedStartPivot) retainedBefore.push(retained);
      else retainedAfter.push(retained);
      counters.previouslyObserved += 1;
      continue;
    }

    const oldPresentOrd = prevPresentIndex.get(prev.logicalId) ?? 0;
    const interiorDeletionAtRest =
      !scrollMoved &&
      recycledAttrIndices.size === 0 &&
      newAddedInDataset === 0 &&
      oldPresentOrd > minSurvivingOrd &&
      oldPresentOrd < maxSurvivingOrd;

    if (isVirtualized && !interiorDeletionAtRest) {
      // Viewport virtualization: retain full record as previously-observed, never delete!
      newlyMarkedAbsent += 1;
      counters.previouslyObserved += 1;
      activeLogicalIds.add(prev.logicalId);
      activeEvidenceIds.add(prev.id);
      const retained: DatasetRecord = {
        ...prev,
        presence: "previously-observed",
        values: remapPrevValues(prev.values),
      };
      if (oldPresentOrd < unmatchedStartPivot) retainedBefore.push(retained);
      else retainedAfter.push(retained);
    } else {
      // Explicitly removed from DOM.
      counters.removed += 1;
      pushHistory({
        evidenceId: prev.id,
        logicalId: prev.logicalId,
        evidenceVersion: prev.evidenceVersion,
        previousEvidenceId: prev.previousEvidenceId,
        unit: "record",
        blockLogicalId: dsLogicalId,
        contentHash: prev.contentHash,
        captureId: previousCaptureId,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: prev.lastSeenRevision,
        supersededAtRevision: rev,
        reason: "removed",
        quote: recordQuote(prev),
        url: prev.url,
      });
      ledger.tombstones.set(prev.logicalId, {
        logicalId: prev.logicalId,
        evidenceId: prev.id,
        evidenceVersion: prev.evidenceVersion,
        previousEvidenceId: prev.previousEvidenceId,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: prev.lastSeenRevision,
        removedAtRevision: rev,
        unit: "record",
        blockLogicalId: dsLogicalId,
        kind: "dataset",
        scope: ledger.blockScopes.get(dsLogicalId) ?? null,
        ownId: null,
        key: prev.key,
        keySource: prev.keySource,
        canonicalUrl: prev.url ? canonicalIdentity(prev.url) : null,
        posInSet: prev.posInSet,
        contentHash: prev.contentHash,
      });
    }
  }

  // Combine in logical order: previously-observed above viewport, present records, previously-observed below.
  let combinedRecords = [...retainedBefore, ...presentOut, ...retainedAfter];

  // If every record carries a logical `posInSet`, sort cleanly by logical position.
  if (combinedRecords.length > 1 && combinedRecords.every((r) => r.posInSet !== null)) {
    combinedRecords.sort((a, b) => (a.posInSet ?? 0) - (b.posInSet ?? 0));
  }

  // Enforce bounded in-memory dataset size: always prioritize `present` records, evicting oldest
  // `previously-observed` records first and reporting `retained-records` partial coverage.
  let evictedPreviouslyObserved = prevDs.evictedPreviouslyObserved;
  if (combinedRecords.length > reconciliationLimits.maxRecordsPerDataset) {
    const presentSet = combinedRecords.filter((r) => r.presence === "present");
    const absentSet = combinedRecords.filter((r) => r.presence === "previously-observed");
    const budgetForAbsent = Math.max(
      0,
      reconciliationLimits.maxRecordsPerDataset - presentSet.length,
    );
    if (absentSet.length > budgetForAbsent) {
      // Keep the most recently observed absent records.
      const keepAbsent = new Set(
        [...absentSet]
          .sort((a, b) => b.lastSeenRevision - a.lastSeenRevision)
          .slice(0, budgetForAbsent)
          .map((r) => r.logicalId),
      );
      const evicted = absentSet.length - keepAbsent.size;
      evictedPreviouslyObserved += evicted;
      reasons.add("retained-records");
      combinedRecords = combinedRecords.filter(
        (r) => r.presence === "present" || keepAbsent.has(r.logicalId),
      );
    }
    if (combinedRecords.length > reconciliationLimits.maxRecordsPerDataset) {
      combinedRecords = combinedRecords.slice(0, reconciliationLimits.maxRecordsPerDataset);
      reasons.add("records");
    }
  }

  // Recompute record-level duplicateOf cleanly.
  const firstByRecHash = new Map<string, EvidenceId>();
  combinedRecords = combinedRecords.map((rec) => {
    const dup = firstByRecHash.get(rec.contentHash) ?? null;
    if (!dup) firstByRecHash.set(rec.contentHash, rec.id);
    return { ...rec, duplicateOf: dup };
  });

  // Update dataset block's own contentHash & versioned id.
  const dsContentHash = hash64(
    `dataset\n${JSON.stringify([
      mergedFields.map((f) => f.key),
      combinedRecords.map((r) => [r.contentHash, r.presence]),
    ])}`,
  );
  const dsChanged = dsContentHash !== prevDs.contentHash;
  let dsId = prevDs.id;
  let dsVersion = prevDs.evidenceVersion;
  let dsPrevId = prevDs.previousEvidenceId;
  if (dsChanged) {
    dsVersion = Math.max(prevDs.evidenceVersion, ledger.versionCounters.get(dsLogicalId) ?? 0) + 1;
    recordVersion(ledger, dsLogicalId, dsVersion);
    dsId = mintVersionedEvidenceId(ledger, pageKey, dsLogicalId, dsVersion, dsContentHash);
    dsPrevId = prevDs.id;
  }
  activeEvidenceIds.add(dsId);

  const declaredTotal = nextDs.declaredTotalRecords ?? prevDs.declaredTotalRecords ?? null;
  const finalVirtualized = isVirtualized || newlyMarkedAbsent > 0;
  if (
    finalVirtualized &&
    !endOfContent &&
    (declaredTotal === null || combinedRecords.length < declaredTotal)
  ) {
    reasons.add("virtualized");
  }

  return {
    ...nextDs,
    id: dsId,
    logicalId: dsLogicalId,
    evidenceVersion: dsVersion,
    previousEvidenceId: dsPrevId,
    firstSeenRevision: prevDs.firstSeenRevision,
    lastSeenRevision: rev,
    presence: "present",
    identityConfidence: collectionAmbiguous ? "ambiguous" : nextDs.identityConfidence,
    contentHash: dsContentHash,
    fields: mergedFields,
    records: combinedRecords,
    virtualized: finalVirtualized,
    collectionAmbiguous: prevDs.collectionAmbiguous || collectionAmbiguous,
    evictedPreviouslyObserved,
    declaredTotalRecords: declaredTotal,
  };
}

// =========================================================================
// Table matching and row-level reconciliation
// =========================================================================

function matchTables(
  prevTables: TableBlock[],
  nextTables: TableBlock[],
  prevScopeOf: (b: GraphBlock) => string,
  nextScopeOf: (b: GraphBlock) => string,
  prevMetaOf: (b: GraphBlock) => BlockCaptureMeta | undefined,
  nextMetaOf: (b: GraphBlock) => BlockCaptureMeta | undefined,
): { nextTable: TableBlock; prevTable: TableBlock | null; ambiguous: boolean }[] {
  const used = new Set<TableBlock>();
  const results: { nextTable: TableBlock; prevTable: TableBlock | null; ambiguous: boolean }[] = [];
  for (const nextTable of nextTables) {
    const nCid = nextMetaOf(nextTable)?.containerId ?? null;
    const candidates = prevTables
      .filter((p) => !used.has(p))
      .map((prevTable) => {
        const pCid = prevMetaOf(prevTable)?.containerId ?? null;
        if (nCid && pCid && nCid === pCid) return { prevTable, score: 1000 };
        if (nextTable.region !== prevTable.region) return { prevTable, score: 0 };
        let score = 0;
        if (nextScopeOf(nextTable) === prevScopeOf(prevTable)) score += 30;
        if (nextTable.caption && nextTable.caption === prevTable.caption) score += 40;
        const colOverlap = jaccard(
          nextTable.columns.map((c) => c.label ?? `col:${c.index}`),
          prevTable.columns.map((c) => c.label ?? `col:${c.index}`),
        );
        score += colOverlap * 30;
        if (nextTable.address === prevTable.address) score += 10;
        return { prevTable, score: colOverlap >= 0.4 || score >= 40 ? score : 0 };
      })
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best) {
      results.push({ nextTable, prevTable: null, ambiguous: false });
      continue;
    }
    const tied = candidates.filter((c) => Math.abs(c.score - best.score) < 0.01);
    used.add(best.prevTable);
    results.push({
      nextTable,
      prevTable: best.prevTable,
      ambiguous: tied.length > 1 && best.score < 1000,
    });
  }
  return results;
}

function reconcileTable(
  prevTable: TableBlock,
  nextTable: TableBlock,
  previousCaptureId: string,
  rev: number,
  pageKey: string,
  ledger: ReconciliationLedger,
  ambiguousCollection: boolean,
  activeLogicalIds: Set<string>,
  activeEvidenceIds: Set<string>,
  counters: Counters,
  pushHistory: (entry: HistoricalEvidence) => void,
): TableBlock {
  const tableLogicalId = prevTable.logicalId;
  activeLogicalIds.add(tableLogicalId);
  ledger.usedLogicalIds.add(tableLogicalId);

  const matchedPrev = new Set<number>();
  const rowMatches = new Array<{
    prevIdx: number;
    strategy: IdentityStrategy;
    confidence: IdentityConfidence;
    edited: boolean;
  } | null>(nextTable.rows.length).fill(null);

  const prevByHash = new Map<string, number[]>();
  const prevByKey = new Map<string, number[]>();
  const prevByLabel = new Map<string, number[]>();
  prevTable.rows.forEach((row, idx) => {
    prevByHash.set(row.contentHash, [...(prevByHash.get(row.contentHash) ?? []), idx]);
    if (row.rowKey) prevByKey.set(row.rowKey, [...(prevByKey.get(row.rowKey) ?? []), idx]);
    if (!row.header && row.label)
      prevByLabel.set(row.label, [...(prevByLabel.get(row.label) ?? []), idx]);
  });

  // Pass 1: exact contentHash (1-to-1)
  nextTable.rows.forEach((row, i) => {
    const avail = (prevByHash.get(row.contentHash) ?? []).filter((idx) => !matchedPrev.has(idx));
    if (avail.length > 0 && avail[0] !== undefined) {
      matchedPrev.add(avail[0]);
      rowMatches[i] = {
        prevIdx: avail[0],
        strategy: prevTable.rows[avail[0]]?.identityStrategy ?? "content-scoped",
        confidence: prevTable.rows[avail[0]]?.identityConfidence ?? "structural",
        edited: false,
      };
    }
  });

  // Pass 2: unique explicit rowKey
  const nextKeyCounts = new Map<string, number>();
  const nextLabelCounts = new Map<string, number>();
  for (const row of nextTable.rows) {
    if (row.rowKey) nextKeyCounts.set(row.rowKey, (nextKeyCounts.get(row.rowKey) ?? 0) + 1);
    if (!row.header && row.label)
      nextLabelCounts.set(row.label, (nextLabelCounts.get(row.label) ?? 0) + 1);
  }
  nextTable.rows.forEach((row, i) => {
    if (rowMatches[i] || !row.rowKey || nextKeyCounts.get(row.rowKey) !== 1) return;
    const avail = (prevByKey.get(row.rowKey) ?? []).filter((idx) => !matchedPrev.has(idx));
    if (avail.length === 1 && avail[0] !== undefined) {
      matchedPrev.add(avail[0]);
      rowMatches[i] = {
        prevIdx: avail[0],
        strategy: "attribute",
        confidence: "strong",
        edited: true,
      };
    }
  });

  // Pass 3: unique non-header row label (<th scope="row">)
  nextTable.rows.forEach((row, i) => {
    if (rowMatches[i] || row.header || !row.label || nextLabelCounts.get(row.label) !== 1) return;
    const avail = (prevByLabel.get(row.label) ?? []).filter((idx) => !matchedPrev.has(idx));
    if (avail.length === 1 && avail[0] !== undefined) {
      matchedPrev.add(avail[0]);
      rowMatches[i] = {
        prevIdx: avail[0],
        strategy: "structural",
        confidence: "strong",
        edited: true,
      };
    }
  });

  // Pass 4: edited at same row index
  nextTable.rows.forEach((row, i) => {
    if (rowMatches[i]) return;
    const prevRow = prevTable.rows[i];
    if (prevRow && !matchedPrev.has(i) && prevRow.header === row.header) {
      matchedPrev.add(i);
      const sameFirstCell = Boolean(
        row.cells[0]?.text && prevRow.cells[0]?.text && row.cells[0].text === prevRow.cells[0].text,
      );
      rowMatches[i] = {
        prevIdx: i,
        strategy: "position",
        confidence: sameFirstCell ? "structural" : "ambiguous",
        edited: true,
      };
      if (!sameFirstCell) counters.ambiguousMatches += 1;
    }
  });

  const surviving: { nextIdx: number; prevIdx: number }[] = [];
  rowMatches.forEach((m, nextIdx) => {
    if (m && !m.edited) surviving.push({ nextIdx, prevIdx: m.prevIdx });
  });
  const lis = lisMask(surviving.map((s) => s.prevIdx));
  const movedRows = new Set<number>();
  surviving.forEach((s, k) => {
    if (!lis[k]) movedRows.add(s.nextIdx);
  });

  const reconciledRows: TableRow[] = nextTable.rows.map((row, i): TableRow => {
    const m = rowMatches[i];
    if (!m) {
      counters.added += 1;
      const logicalId = ensureUniqueLogicalId(ledger, pageKey, row.logicalId, activeLogicalIds);
      const id = ensureUniqueEvidenceId(ledger, pageKey, row.id, activeEvidenceIds);
      recordVersion(ledger, logicalId, 1);
      return { ...row, id, logicalId, firstSeenRevision: rev, lastSeenRevision: rev };
    }
    const prev = prevTable.rows[m.prevIdx] as TableRow;
    activeLogicalIds.add(prev.logicalId);
    ledger.usedLogicalIds.add(prev.logicalId);
    if (m.edited) {
      const nextVersion =
        Math.max(prev.evidenceVersion, ledger.versionCounters.get(prev.logicalId) ?? 0) + 1;
      recordVersion(ledger, prev.logicalId, nextVersion);
      const newId = mintVersionedEvidenceId(
        ledger,
        pageKey,
        prev.logicalId,
        nextVersion,
        row.contentHash,
      );
      activeEvidenceIds.add(newId);
      pushHistory({
        evidenceId: prev.id,
        logicalId: prev.logicalId,
        evidenceVersion: prev.evidenceVersion,
        previousEvidenceId: prev.previousEvidenceId,
        unit: "table-row",
        blockLogicalId: tableLogicalId,
        contentHash: prev.contentHash,
        captureId: previousCaptureId,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: prev.lastSeenRevision,
        supersededAtRevision: rev,
        reason: "updated",
        quote: rowQuote(prev),
        url: null,
      });
      counters.changed += 1;
      return {
        ...row,
        id: newId,
        logicalId: prev.logicalId,
        evidenceVersion: nextVersion,
        previousEvidenceId: prev.id,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: rev,
        presence: "present",
        identityStrategy: m.strategy,
        identityConfidence: m.confidence,
      };
    }
    activeEvidenceIds.add(prev.id);
    if (movedRows.has(i)) counters.moved += 1;
    else counters.unchanged += 1;
    return {
      ...row,
      id: prev.id,
      logicalId: prev.logicalId,
      evidenceVersion: prev.evidenceVersion,
      previousEvidenceId: prev.previousEvidenceId,
      firstSeenRevision: prev.firstSeenRevision,
      lastSeenRevision: rev,
      presence: "present",
      identityStrategy: m.strategy,
      identityConfidence: m.confidence,
    };
  });

  prevTable.rows.forEach((prevRow, idx) => {
    if (matchedPrev.has(idx)) return;
    counters.removed += 1;
    pushHistory({
      evidenceId: prevRow.id,
      logicalId: prevRow.logicalId,
      evidenceVersion: prevRow.evidenceVersion,
      previousEvidenceId: prevRow.previousEvidenceId,
      unit: "table-row",
      blockLogicalId: tableLogicalId,
      contentHash: prevRow.contentHash,
      captureId: previousCaptureId,
      firstSeenRevision: prevRow.firstSeenRevision,
      lastSeenRevision: prevRow.lastSeenRevision,
      supersededAtRevision: rev,
      reason: "removed",
      quote: rowQuote(prevRow),
      url: null,
    });
  });

  const tableChanged = nextTable.contentHash !== prevTable.contentHash;
  let tableId = prevTable.id;
  let tableVersion = prevTable.evidenceVersion;
  let tablePrevId = prevTable.previousEvidenceId;
  if (tableChanged) {
    tableVersion =
      Math.max(prevTable.evidenceVersion, ledger.versionCounters.get(tableLogicalId) ?? 0) + 1;
    recordVersion(ledger, tableLogicalId, tableVersion);
    tableId = mintVersionedEvidenceId(
      ledger,
      pageKey,
      tableLogicalId,
      tableVersion,
      nextTable.contentHash,
    );
    tablePrevId = prevTable.id;
  }
  activeEvidenceIds.add(tableId);

  return {
    ...nextTable,
    id: tableId,
    logicalId: tableLogicalId,
    evidenceVersion: tableVersion,
    previousEvidenceId: tablePrevId,
    firstSeenRevision: prevTable.firstSeenRevision,
    lastSeenRevision: rev,
    presence: "present",
    identityConfidence: ambiguousCollection ? "ambiguous" : nextTable.identityConfidence,
    rows: reconciledRows,
  };
}

// =========================================================================
// Ordinary blocks (headings, paragraphs, quotes, lists, code, images)
// =========================================================================

function reconcileSimpleBlocks(
  prevSimple: GraphBlock[],
  nextSimple: GraphBlock[],
  previousCaptureId: string,
  rev: number,
  pageKey: string,
  ledger: ReconciliationLedger,
  prevScopeOf: (b: GraphBlock) => string,
  nextScopeOf: (b: GraphBlock) => string,
  prevOwnIdOf: (b: GraphBlock) => string | null,
  nextOwnIdOf: (b: GraphBlock) => string | null,
  nextIndexOf: Map<GraphBlock, number>,
  reconciledByNextIndex: Map<number, GraphBlock>,
  activeLogicalIds: Set<string>,
  activeEvidenceIds: Set<string>,
  counters: Counters,
  pushHistory: (entry: HistoricalEvidence) => void,
): void {
  const matchedPrev = new Set<number>();
  interface SimpleMatch {
    prevIdx?: number;
    tomb?: TombstoneEntry;
    strategy: IdentityStrategy;
    confidence: IdentityConfidence;
    edited: boolean;
    relocated: boolean;
  }
  const matches = new Array<SimpleMatch | null>(nextSimple.length).fill(null);

  const prevByScopeHash = new Map<string, number[]>();
  const prevByKindOwnId = new Map<string, number[]>();
  const prevByKindHash = new Map<string, number[]>();
  const prevByAddress = new Map<string, number>();

  prevSimple.forEach((b, idx) => {
    const scopeKey = `${b.kind}|${prevScopeOf(b)}|${b.contentHash}`;
    prevByScopeHash.set(scopeKey, [...(prevByScopeHash.get(scopeKey) ?? []), idx]);
    const ownId = prevOwnIdOf(b);
    if (ownId) {
      const k = `${b.kind}|${ownId}`;
      prevByKindOwnId.set(k, [...(prevByKindOwnId.get(k) ?? []), idx]);
    }
    const kindHash = `${b.kind}|${b.contentHash}`;
    prevByKindHash.set(kindHash, [...(prevByKindHash.get(kindHash) ?? []), idx]);
    prevByAddress.set(`${b.kind}|${b.address}`, idx);
  });

  const nextKindHashCounts = new Map<string, number>();
  const nextOwnIdCounts = new Map<string, number>();
  for (const b of nextSimple) {
    const kh = `${b.kind}|${b.contentHash}`;
    nextKindHashCounts.set(kh, (nextKindHashCounts.get(kh) ?? 0) + 1);
    const ownId = nextOwnIdOf(b);
    if (ownId) {
      const k = `${b.kind}|${ownId}`;
      nextOwnIdCounts.set(k, (nextOwnIdCounts.get(k) ?? 0) + 1);
    }
  }

  // Pass 1: Same kind + same scope + same contentHash (1-to-1 in order; never merges duplicates).
  nextSimple.forEach((b, i) => {
    const scopeKey = `${b.kind}|${nextScopeOf(b)}|${b.contentHash}`;
    const avail = (prevByScopeHash.get(scopeKey) ?? []).filter((idx) => !matchedPrev.has(idx));
    if (avail.length > 0 && avail[0] !== undefined) {
      matchedPrev.add(avail[0]);
      const prev = prevSimple[avail[0]] as GraphBlock;
      matches[i] = {
        prevIdx: avail[0],
        strategy: prev.identityStrategy,
        confidence: prev.identityConfidence,
        edited: false,
        relocated: false,
      };
    }
  });

  // Pass 2: Same kind + explicit unique ownId (supports both edit and relocation with strong id).
  nextSimple.forEach((b, i) => {
    if (matches[i]) return;
    const ownId = nextOwnIdOf(b);
    if (!ownId) return;
    const k = `${b.kind}|${ownId}`;
    if (nextOwnIdCounts.get(k) !== 1) return;
    const avail = (prevByKindOwnId.get(k) ?? []).filter((idx) => !matchedPrev.has(idx));
    if (avail.length === 1 && avail[0] !== undefined) {
      matchedPrev.add(avail[0]);
      const prev = prevSimple[avail[0]] as GraphBlock;
      matches[i] = {
        prevIdx: avail[0],
        strategy: "anchor",
        confidence: "strong",
        edited: prev.contentHash !== b.contentHash,
        relocated: prevScopeOf(prev) !== nextScopeOf(b),
      };
    }
  });

  // Pass 3: Cross-scope relocation ONLY when strictly grounded and unambiguous (never matching
  // short boilerplate or repeated text alone).
  nextSimple.forEach((b, i) => {
    if (matches[i]) return;
    const kh = `${b.kind}|${b.contentHash}`;
    if (nextKindHashCounts.get(kh) !== 1) return;
    const totalPrevWithHash = prevByKindHash.get(kh)?.length ?? 0;
    if (totalPrevWithHash !== 1) return;
    const avail = (prevByKindHash.get(kh) ?? []).filter((idx) => !matchedPrev.has(idx));
    if (avail.length !== 1 || avail[0] === undefined) return;
    const hasGroundedRef = blockStrongLinks(b).length > 0 || blockTextLength(b) >= 24;
    if (!hasGroundedRef) return;
    matchedPrev.add(avail[0]);
    matches[i] = {
      prevIdx: avail[0],
      strategy: blockStrongLinks(b).length > 0 ? "link" : "content-scoped",
      confidence: "structural",
      edited: false,
      relocated: true,
    };
  });

  // Pass 4: Edited in place at the exact same semantic address (`scope[ordinal]`).
  nextSimple.forEach((b, i) => {
    if (matches[i]) return;
    const prevIdx = prevByAddress.get(`${b.kind}|${b.address}`);
    if (prevIdx !== undefined && !matchedPrev.has(prevIdx)) {
      matchedPrev.add(prevIdx);
      matches[i] = {
        prevIdx,
        strategy: "position",
        confidence: "structural",
        edited: true,
        relocated: false,
      };
    }
  });

  // Pass 5: Tombstone reinsertion check (explicit ownId, or unique same-scope+contentHash).
  const blockTombstones = [...ledger.tombstones.values()].filter((t) => t.unit === "block");
  nextSimple.forEach((b, i) => {
    if (matches[i]) return;
    const ownId = nextOwnIdOf(b);
    if (ownId) {
      const tomb = blockTombstones.find((t) => t.kind === b.kind && t.ownId === ownId);
      if (tomb) {
        matches[i] = {
          tomb,
          strategy: "anchor",
          confidence: "strong",
          edited: tomb.contentHash !== b.contentHash,
          relocated: tomb.scope !== nextScopeOf(b),
        };
        return;
      }
    }
    const scope = nextScopeOf(b);
    const sameScopeTombs = blockTombstones.filter(
      (t) => t.kind === b.kind && t.scope === scope && t.contentHash === b.contentHash,
    );
    if (sameScopeTombs.length === 1 && sameScopeTombs[0]) {
      matches[i] = {
        tomb: sameScopeTombs[0],
        strategy: "content-scoped",
        confidence: "structural",
        edited: false,
        relocated: false,
      };
    }
  });

  // Detect intra-scope reorderings via LIS per scope.
  const scopeGroups = new Map<string, { nextIdx: number; prevIdx: number }[]>();
  matches.forEach((m, nextIdx) => {
    if (m?.prevIdx !== undefined && !m.edited && !m.relocated) {
      const b = nextSimple[nextIdx] as GraphBlock;
      const scope = nextScopeOf(b);
      scopeGroups.set(scope, [...(scopeGroups.get(scope) ?? []), { nextIdx, prevIdx: m.prevIdx }]);
    }
  });
  const reordered = new Set<number>();
  for (const group of scopeGroups.values()) {
    const mask = lisMask(group.map((g) => g.prevIdx));
    group.forEach((g, k) => {
      if (!mask[k]) reordered.add(g.nextIdx);
    });
  }

  // Emit reconciled blocks.
  nextSimple.forEach((b, i) => {
    const outIdx = nextIndexOf.get(b) as number;
    const m = matches[i];
    if (!m) {
      counters.added += 1;
      const cloned = cloneBlock(b);
      cloned.logicalId = ensureUniqueLogicalId(ledger, pageKey, cloned.logicalId, activeLogicalIds);
      cloned.id = ensureUniqueEvidenceId(ledger, pageKey, cloned.id, activeEvidenceIds);
      recordVersion(ledger, cloned.logicalId, 1);
      reconciledByNextIndex.set(outIdx, cloned);
      return;
    }
    if (m.tomb) {
      const tomb = m.tomb;
      ledger.tombstones.delete(tomb.logicalId);
      activeLogicalIds.add(tomb.logicalId);
      ledger.usedLogicalIds.add(tomb.logicalId);
      counters.reappeared += 1;
      counters.duplicatesAvoided += 1;
      const cloned = cloneBlock(b);
      if (m.edited) {
        const nextVersion =
          Math.max(tomb.evidenceVersion, ledger.versionCounters.get(tomb.logicalId) ?? 0) + 1;
        recordVersion(ledger, tomb.logicalId, nextVersion);
        const newId = mintVersionedEvidenceId(
          ledger,
          pageKey,
          tomb.logicalId,
          nextVersion,
          b.contentHash,
        );
        activeEvidenceIds.add(newId);
        counters.changed += 1;
        Object.assign(cloned, {
          id: newId,
          logicalId: tomb.logicalId,
          evidenceVersion: nextVersion,
          previousEvidenceId: tomb.evidenceId,
          firstSeenRevision: tomb.firstSeenRevision,
          lastSeenRevision: rev,
          presence: "present",
          identityStrategy: m.strategy,
          identityConfidence: m.confidence,
        });
      } else {
        activeEvidenceIds.add(tomb.evidenceId);
        Object.assign(cloned, {
          id: tomb.evidenceId,
          logicalId: tomb.logicalId,
          evidenceVersion: tomb.evidenceVersion,
          previousEvidenceId: tomb.previousEvidenceId,
          firstSeenRevision: tomb.firstSeenRevision,
          lastSeenRevision: rev,
          presence: "present",
          identityStrategy: m.strategy,
          identityConfidence: m.confidence,
        });
      }
      reconciledByNextIndex.set(outIdx, cloned);
      return;
    }

    const prev = prevSimple[m.prevIdx as number] as GraphBlock;
    activeLogicalIds.add(prev.logicalId);
    ledger.usedLogicalIds.add(prev.logicalId);
    const cloned = cloneBlock(b);
    if (m.edited) {
      const nextVersion =
        Math.max(prev.evidenceVersion, ledger.versionCounters.get(prev.logicalId) ?? 0) + 1;
      recordVersion(ledger, prev.logicalId, nextVersion);
      const newId = mintVersionedEvidenceId(
        ledger,
        pageKey,
        prev.logicalId,
        nextVersion,
        b.contentHash,
      );
      activeEvidenceIds.add(newId);
      pushHistory({
        evidenceId: prev.id,
        logicalId: prev.logicalId,
        evidenceVersion: prev.evidenceVersion,
        previousEvidenceId: prev.previousEvidenceId,
        unit: "block",
        blockLogicalId: prev.logicalId,
        contentHash: prev.contentHash,
        captureId: previousCaptureId,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: prev.lastSeenRevision,
        supersededAtRevision: rev,
        reason: "updated",
        quote: prev.anchor.quote,
        url: null,
      });
      counters.changed += 1;
      Object.assign(cloned, {
        id: newId,
        logicalId: prev.logicalId,
        evidenceVersion: nextVersion,
        previousEvidenceId: prev.id,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: rev,
        presence: "present",
        identityStrategy: m.strategy,
        identityConfidence: m.confidence,
      });
    } else {
      activeEvidenceIds.add(prev.id);
      if (m.relocated || reordered.has(i)) counters.moved += 1;
      else counters.unchanged += 1;
      Object.assign(cloned, {
        id: prev.id,
        logicalId: prev.logicalId,
        evidenceVersion: prev.evidenceVersion,
        previousEvidenceId: prev.previousEvidenceId,
        firstSeenRevision: prev.firstSeenRevision,
        lastSeenRevision: rev,
        presence: "present",
        identityStrategy: m.strategy,
        identityConfidence: m.confidence,
      });
    }
    reconciledByNextIndex.set(outIdx, cloned);
  });

  // Record explicitly removed previous blocks into history and tombstones.
  prevSimple.forEach((prev, idx) => {
    if (matchedPrev.has(idx)) return;
    counters.removed += 1;
    pushHistory({
      evidenceId: prev.id,
      logicalId: prev.logicalId,
      evidenceVersion: prev.evidenceVersion,
      previousEvidenceId: prev.previousEvidenceId,
      unit: "block",
      blockLogicalId: prev.logicalId,
      contentHash: prev.contentHash,
      captureId: previousCaptureId,
      firstSeenRevision: prev.firstSeenRevision,
      lastSeenRevision: prev.lastSeenRevision,
      supersededAtRevision: rev,
      reason: "removed",
      quote: prev.anchor.quote,
      url: null,
    });
    ledger.tombstones.set(prev.logicalId, {
      logicalId: prev.logicalId,
      evidenceId: prev.id,
      evidenceVersion: prev.evidenceVersion,
      previousEvidenceId: prev.previousEvidenceId,
      firstSeenRevision: prev.firstSeenRevision,
      lastSeenRevision: prev.lastSeenRevision,
      removedAtRevision: rev,
      unit: "block",
      blockLogicalId: prev.logicalId,
      kind: prev.kind,
      scope: prevScopeOf(prev),
      ownId: prevOwnIdOf(prev),
      key: null,
      keySource: null,
      canonicalUrl: null,
      posInSet: null,
      contentHash: prev.contentHash,
    });
  });
}

function cloneBlock(block: GraphBlock): GraphBlock {
  return structuredClone(block);
}

// =========================================================================
// Targeted container recapture reconciliation
// =========================================================================

/**
 * Reconciles a targeted isolated-world recapture of 1–4 mutated containers directly onto the
 * previous graph, avoiding full-page re-traversal. Falls back honestly whenever structural
 * assumptions do not hold (disconnected root, heading/landmark change, unknown token, etc.).
 */
export function reconcileTargetedCapture(
  previous: PageGraph | PageGraphBody,
  targeted: RawTargetedCapture,
  options: TargetedReconcileOptions,
): TargetedReconcileResult {
  if (targeted.fallbackRequired) {
    return { fallbackRequired: true, reason: targeted.fallbackReason ?? "extractor-fallback" };
  }
  if (targeted.targets.length === 0) {
    return { fallbackRequired: true, reason: "no-targets" };
  }
  if (targeted.title !== previous.source.title) {
    return { fallbackRequired: true, reason: "title-changed" };
  }

  const { ledger } = options;
  const pageKey = `${options.source.pageInstanceId}|${previous.source.canonicalUrl}`;
  const rev = options.source.captureRevision;
  const counters = emptyCounters();
  const newHistory: HistoricalEvidence[] = [];
  const reasons = new Set<CaptureLimit>(targeted.limits);
  for (const r of previous.coverage.reasons) {
    if (r !== "time" && r !== "build-time") reasons.add(r);
  }

  // Validate all targets before patching anything.
  const bindings = new Map<string, { binding: TargetTokenBinding; blockIndex: number }>();
  const targetedBlockIndices = new Set<number>();
  for (const entry of targeted.targets) {
    if (!entry.connected || !entry.compatible) {
      return { fallbackRequired: true, reason: "target-incompatible" };
    }
    const binding = ledger.targetTokens.get(entry.token);
    if (!binding) return { fallbackRequired: true, reason: "unknown-target-token" };
    const blockIndex = previous.blocks.findIndex((b) => b.logicalId === binding.blockLogicalId);
    if (blockIndex < 0) return { fallbackRequired: true, reason: "target-block-missing" };
    if (entry.blocks.length !== 1)
      return { fallbackRequired: true, reason: "target-cardinality-changed" };
    const rawBlock = entry.blocks[0];
    if (!rawBlock || rawBlock.kind === "heading") {
      return { fallbackRequired: true, reason: "heading-in-target" };
    }
    const expectedRawKind = binding.kind === "dataset" ? "records" : binding.kind;
    if (rawBlock.kind !== expectedRawKind) {
      return { fallbackRequired: true, reason: "target-kind-changed" };
    }
    bindings.set(entry.token, { binding, blockIndex });
    targetedBlockIndices.add(blockIndex);
  }

  // Build fresh blocks for the targeted entries using the exact same normalization & typing pipeline.
  const rawBlocks: RawBlock[] = targeted.targets.map((entry) => entry.blocks[0] as RawBlock);
  const built = buildPageGraphWithMeta(
    {
      version: 1,
      url: targeted.url,
      title: targeted.title,
      lang: previous.source.lang,
      contentType: targeted.contentType,
      meta: {
        description: previous.meta.description,
        siteName: previous.source.siteName,
        type: previous.meta.type,
        author: previous.meta.author,
        published: previous.meta.published,
        modified: previous.meta.modified,
        canonical: null,
      },
      signals: targeted.signals,
      withheld: targeted.withheld,
      blocks: rawBlocks,
      navigation: [],
      stats: {
        elements: 0,
        hidden: 0,
        controls: 0,
        editable: 0,
        sensitiveFields: 0,
        footnoteMarkers: 0,
        decorativeImages: 0,
      },
      unsupported: previous.coverage.unsupported,
      limits: targeted.limits,
      scroll: targeted.scroll,
      timing: targeted.timing,
    },
    {
      captureId: options.captureId,
      source: options.source,
      ...(options.deadline !== undefined ? { deadline: options.deadline } : {}),
      ...(options.now !== undefined ? { now: options.now } : {}),
    },
  );
  if (built.graph.blocks.length !== targeted.targets.length) {
    return { fallbackRequired: true, reason: "target-block-filtered" };
  }

  const activeLogicalIds = new Set<string>();
  const activeEvidenceIds = new Set<string>();
  const nextBlocks = previous.blocks.map((b, idx) => {
    const cloned = cloneBlock(b);
    if (!targetedBlockIndices.has(idx)) {
      activeLogicalIds.add(cloned.logicalId);
      activeEvidenceIds.add(cloned.id);
      if (cloned.kind === "dataset") {
        for (const r of cloned.records) {
          activeLogicalIds.add(r.logicalId);
          activeEvidenceIds.add(r.id);
          if (r.presence === "present") counters.unchanged += 1;
          else if (r.presence === "previously-observed") counters.previouslyObserved += 1;
        }
      } else if (cloned.kind === "table") {
        for (const r of cloned.rows) {
          activeLogicalIds.add(r.logicalId);
          activeEvidenceIds.add(r.id);
          counters.unchanged += 1;
        }
      } else {
        counters.unchanged += 1;
      }
    }
    return cloned;
  });

  const prevScroll = ledger.scroll;
  const pageScrollDelta =
    prevScroll && targeted.scroll ? Math.abs(targeted.scroll.scrollTop - prevScroll.scrollTop) : 0;

  const pushHistory = (entry: HistoricalEvidence) => {
    newHistory.push(entry);
    ledger.usedEvidenceIds.add(entry.evidenceId);
    ledger.usedLogicalIds.add(entry.logicalId);
  };

  // Reconcile each targeted block against its predecessor in place.
  targeted.targets.forEach((entry, tIdx) => {
    const mapped = bindings.get(entry.token);
    const fresh = built.graph.blocks[tIdx];
    if (!mapped || !fresh) return;
    const prevBlock = previous.blocks[mapped.blockIndex];
    if (!prevBlock) return;
    const fMeta = built.meta.blocks.get(fresh.id);

    // Restore original section placement & semantic address.
    fresh.sectionId = mapped.binding.sectionId;
    fresh.address = mapped.binding.address;
    fresh.region = mapped.binding.region;

    if (prevBlock.kind === "dataset" && fresh.kind === "dataset") {
      const reconciled = reconcileDataset(
        prevBlock,
        fresh,
        previous.captureId,
        rev,
        pageKey,
        ledger,
        fMeta,
        pageScrollDelta,
        false,
        false,
        activeLogicalIds,
        activeEvidenceIds,
        counters,
        pushHistory,
        reasons,
      );
      nextBlocks[mapped.blockIndex] = reconciled;
      // Update dataset memory in ledger.
      const existingMem = ledger.datasets.get(reconciled.logicalId);
      const recordOffsets = new Map<LogicalId, number | null>(existingMem?.recordOffsets);
      const recordSlotKeys = new Map<LogicalId, string | null>(existingMem?.recordSlotKeys);
      const present = reconciled.records.filter((r) => r.presence === "present");
      if (fMeta && fMeta.records.length === present.length) {
        present.forEach((r, idx) => {
          recordOffsets.set(r.logicalId, fMeta.records[idx]?.virtualOffset ?? null);
          recordSlotKeys.set(r.logicalId, fMeta.records[idx]?.slotKey ?? null);
        });
      }
      ledger.datasets.set(reconciled.logicalId, {
        scroll: fMeta?.virtualization
          ? {
              scrollTop: fMeta.virtualization.scrollTop,
              scrollHeight: fMeta.virtualization.scrollHeight,
              clientHeight: fMeta.virtualization.clientHeight,
            }
          : (existingMem?.scroll ?? null),
        containerId: fMeta?.containerId ?? existingMem?.containerId ?? null,
        containerSignature: fMeta?.containerSignature ?? existingMem?.containerSignature ?? null,
        signature: fMeta?.signature ?? existingMem?.signature ?? null,
        slotRecyclingDetected: existingMem?.slotRecyclingDetected ?? false,
        recordOffsets,
        recordSlotKeys,
      });
    } else if (prevBlock.kind === "table" && fresh.kind === "table") {
      nextBlocks[mapped.blockIndex] = reconcileTable(
        prevBlock,
        fresh,
        previous.captureId,
        rev,
        pageKey,
        ledger,
        false,
        activeLogicalIds,
        activeEvidenceIds,
        counters,
        pushHistory,
      );
    } else if (prevBlock.kind === fresh.kind) {
      activeLogicalIds.add(prevBlock.logicalId);
      const edited = prevBlock.contentHash !== fresh.contentHash;
      const cloned = cloneBlock(fresh);
      if (edited) {
        const nextVersion =
          Math.max(
            prevBlock.evidenceVersion,
            ledger.versionCounters.get(prevBlock.logicalId) ?? 0,
          ) + 1;
        recordVersion(ledger, prevBlock.logicalId, nextVersion);
        const newId = mintVersionedEvidenceId(
          ledger,
          pageKey,
          prevBlock.logicalId,
          nextVersion,
          fresh.contentHash,
        );
        activeEvidenceIds.add(newId);
        pushHistory({
          evidenceId: prevBlock.id,
          logicalId: prevBlock.logicalId,
          evidenceVersion: prevBlock.evidenceVersion,
          previousEvidenceId: prevBlock.previousEvidenceId,
          unit: "block",
          blockLogicalId: prevBlock.logicalId,
          contentHash: prevBlock.contentHash,
          captureId: previous.captureId,
          firstSeenRevision: prevBlock.firstSeenRevision,
          lastSeenRevision: prevBlock.lastSeenRevision,
          supersededAtRevision: rev,
          reason: "updated",
          quote: prevBlock.anchor.quote,
          url: null,
        });
        counters.changed += 1;
        Object.assign(cloned, {
          id: newId,
          logicalId: prevBlock.logicalId,
          evidenceVersion: nextVersion,
          previousEvidenceId: prevBlock.id,
          firstSeenRevision: prevBlock.firstSeenRevision,
          lastSeenRevision: rev,
          presence: "present",
          identityStrategy: prevBlock.identityStrategy,
          identityConfidence: prevBlock.identityConfidence,
        });
      } else {
        activeEvidenceIds.add(prevBlock.id);
        counters.unchanged += 1;
        Object.assign(cloned, {
          id: prevBlock.id,
          logicalId: prevBlock.logicalId,
          evidenceVersion: prevBlock.evidenceVersion,
          previousEvidenceId: prevBlock.previousEvidenceId,
          firstSeenRevision: prevBlock.firstSeenRevision,
          lastSeenRevision: rev,
          presence: "present",
          identityStrategy: prevBlock.identityStrategy,
          identityConfidence: prevBlock.identityConfidence,
        });
      }
      nextBlocks[mapped.blockIndex] = cloned;
    }
  });

  // Recompute order, duplicateOf, instructionLike, counts, and bounded history.
  const firstByContent = new Map<string, EvidenceId>();
  let instructionLike = 0;
  nextBlocks.forEach((b, idx) => {
    b.order = idx;
    const dupKey = `${b.kind}:${b.contentHash}`;
    const first = firstByContent.get(dupKey) ?? null;
    b.duplicateOf = first;
    if (!first) firstByContent.set(dupKey, b.id);
    if (b.instructionLike) instructionLike += 1;
  });

  const combinedHistory = [...previous.historicalEvidence, ...newHistory];
  let truncatedHistory = previous.truncatedHistory;
  let historicalEvidence = combinedHistory;
  if (combinedHistory.length > reconciliationLimits.maxHistoricalEvidence) {
    const overflow = combinedHistory.length - reconciliationLimits.maxHistoricalEvidence;
    truncatedHistory += overflow;
    historicalEvidence = combinedHistory.slice(overflow);
    reasons.add("history-bound");
  }
  if (targeted.scroll) ledger.scroll = targeted.scroll;
  boundLedger(ledger);

  const counts = countBlocks(nextBlocks, previous.navigation.length, previous.sections.length);
  const graph: PageGraphBody = {
    ...previous,
    captureId: options.captureId,
    source: {
      ...previous.source,
      ...options.source,
      url: targeted.url,
    },
    blocks: nextBlocks,
    pageType: classifyPage(nextBlocks),
    historicalEvidence,
    truncatedHistory,
    coverage: {
      ...previous.coverage,
      status: reasons.size > 0 ? "partial" : "complete",
      reasons: [...reasons],
      counts,
      instructionLike,
    },
  };

  return {
    fallbackRequired: false,
    graph,
    changes: {
      previousCaptureId: previous.captureId,
      previousRevision: previous.source.captureRevision,
      added: counters.added,
      removed: counters.removed,
      changed: counters.changed,
      moved: counters.moved,
      unchanged: counters.unchanged,
      previouslyObserved: counters.previouslyObserved,
      reappeared: counters.reappeared,
      newDatasets: counters.newDatasets,
      duplicatesAvoided: counters.duplicatesAvoided,
      recycledNodesDetected: counters.recycledNodesDetected,
      ambiguousMatches: counters.ambiguousMatches,
      captureMode: "targeted",
    },
    ledger,
  };
}
