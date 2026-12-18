import type { GraphBlock, GraphChanges, PageGraph, PresenceState } from "@morph/contracts";
import type { PageGraphBody } from "./build.js";

interface Unit {
  id: string;
  logicalId: string;
  address: string;
  scope: string;
  hash: string;
  presence: PresenceState;
  order: number;
}

const scopeOf = (address: string) => {
  const bracket = address.lastIndexOf("[");
  return bracket === -1 ? address : address.slice(0, bracket);
};

/** Evidence units: whole blocks, except tables and datasets, which count per row and record. */
function units(blocks: GraphBlock[]): Unit[] {
  let seq = 0;
  return blocks.flatMap((block): Unit[] => {
    if (block.kind === "table")
      return block.rows.map((row, i) => ({
        id: row.id,
        logicalId: row.logicalId,
        address: `${block.address}/row[${i + 1}]`,
        scope: `${block.logicalId}/row`,
        hash: `row:${row.contentHash}`,
        presence: row.presence,
        order: seq++,
      }));
    if (block.kind === "dataset")
      return block.records.map((record) => ({
        id: record.id,
        logicalId: record.logicalId,
        address: `${block.address}/record[${record.key}]`,
        scope: `${block.logicalId}/record`,
        hash: `record:${record.contentHash}`,
        presence: record.presence,
        order: seq++,
      }));
    return [
      {
        id: block.id,
        logicalId: block.logicalId,
        address: block.address,
        scope: `${block.kind}:${scopeOf(block.address)}`,
        hash: `${block.kind}:${block.contentHash}`,
        presence: block.presence,
        order: seq++,
      },
    ];
  });
}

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
  const mask = new Array<boolean>(n).fill(false);
  let k = tailIdx[tails.length - 1] ?? -1;
  while (k >= 0) {
    mask[k] = true;
    k = prev[k] ?? -1;
  }
  return mask;
}

/**
 * Compares two captures of the same page instance using logical ids, versioned evidence ids,
 * scoped content hashes and semantic addresses, distinguishing unchanged, updated, moved,
 * added, removed, reappeared and previously-observed units.
 */
export function diffGraphs(
  previous: Pick<PageGraph | PageGraphBody, "captureId" | "source" | "blocks">,
  next: Pick<PageGraph | PageGraphBody, "blocks">,
): GraphChanges {
  const before = units(previous.blocks);
  const after = units(next.blocks);

  const prevDatasetIds = new Set(
    previous.blocks.filter((b) => b.kind === "dataset").map((b) => b.logicalId),
  );
  const newDatasets = next.blocks.filter(
    (b) => b.kind === "dataset" && !prevDatasetIds.has(b.logicalId),
  ).length;

  const byLogicalId = new Map(before.map((unit) => [unit.logicalId, unit]));
  const byId = new Map(before.map((unit) => [unit.id, unit]));
  const byHash = new Map<string, Unit[]>();
  const byAddress = new Map<string, Unit>();
  for (const unit of before) {
    byHash.set(unit.hash, [...(byHash.get(unit.hash) ?? []), unit]);
    byAddress.set(unit.address, unit);
  }
  const matched = new Set<Unit>();
  const take = (unit: Unit | undefined): unit is Unit => {
    if (!unit || matched.has(unit)) return false;
    matched.add(unit);
    return true;
  };

  let unchanged = 0;
  let changed = 0;
  let added = 0;
  let moved = 0;
  let previouslyObserved = 0;
  let reappeared = 0;

  const pairs = new Map<Unit, Unit>();
  const remaining: Unit[] = [];

  // Pass 1: exact logical id or exact evidence id.
  for (const unit of after) {
    if (unit.presence === "previously-observed") {
      previouslyObserved += 1;
      take(byLogicalId.get(unit.logicalId) ?? byId.get(unit.id));
      continue;
    }
    const prev = byLogicalId.get(unit.logicalId) ?? byId.get(unit.id);
    if (take(prev)) pairs.set(unit, prev);
    else remaining.push(unit);
  }

  // Pass 2: cross-scope relocation by unique content hash.
  const stillUnmatched: Unit[] = [];
  for (const unit of remaining) {
    const candidates = (byHash.get(unit.hash) ?? []).filter((c) => !matched.has(c));
    if (candidates.length === 1 && take(candidates[0])) {
      pairs.set(unit, candidates[0]);
    } else {
      stillUnmatched.push(unit);
    }
  }

  // Pass 3: edited in place at same semantic address.
  for (const unit of stillUnmatched) {
    const prev = byAddress.get(unit.address);
    if (take(prev)) pairs.set(unit, prev);
    else added += 1;
  }

  // Check intra-scope reordering via LIS among unchanged surviving units.
  const scopeGroups = new Map<string, { afterUnit: Unit; prevOrder: number }[]>();
  for (const [afterUnit, prevUnit] of pairs) {
    if (prevUnit.presence === "previously-observed" && afterUnit.presence === "present") {
      reappeared += 1;
      if (prevUnit.hash !== afterUnit.hash) changed += 1;
      continue;
    }
    if (prevUnit.hash !== afterUnit.hash) {
      changed += 1;
      continue;
    }
    if (prevUnit.scope !== afterUnit.scope) {
      moved += 1;
      continue;
    }
    const list = scopeGroups.get(afterUnit.scope) ?? [];
    list.push({ afterUnit, prevOrder: prevUnit.order });
    scopeGroups.set(afterUnit.scope, list);
  }

  for (const group of scopeGroups.values()) {
    const mask = lisMask(group.map((g) => g.prevOrder));
    for (const ok of mask) {
      if (ok) unchanged += 1;
      else moved += 1;
    }
  }

  const removed = before.filter((u) => !matched.has(u) && u.presence === "present").length;
  return {
    previousCaptureId: previous.captureId,
    previousRevision: previous.source.captureRevision,
    added,
    removed,
    changed,
    moved,
    unchanged,
    previouslyObserved,
    reappeared,
    newDatasets,
    duplicatesAvoided: reappeared,
    recycledNodesDetected: 0,
    ambiguousMatches: 0,
    captureMode: "full",
  };
}
