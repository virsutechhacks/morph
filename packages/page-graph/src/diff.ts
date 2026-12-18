import type { GraphBlock, GraphChanges, PageGraph } from "@morph/contracts";
import type { PageGraphBody } from "./build.js";

interface Unit {
  address: string;
  hash: string;
}

/** Evidence units: whole blocks, except tables and datasets, which count per row and record. */
function units(blocks: GraphBlock[]): Unit[] {
  return blocks.flatMap((block): Unit[] => {
    if (block.kind === "table")
      return block.rows.map((row, i) => ({
        address: `${block.address}/row[${i + 1}]`,
        hash: row.contentHash,
      }));
    if (block.kind === "dataset")
      return block.records.map((record) => ({
        address: `${block.address}/record[${record.key}]`,
        hash: record.contentHash,
      }));
    return [{ address: block.address, hash: `${block.kind}:${block.contentHash}` }];
  });
}

/**
 * Compares two captures of the same page instance. Identical content counts as unchanged even
 * when it moved; content at a known address with a different hash is an edit; the rest is added
 * or removed. Records match by their stable key, so a new record does not shift the others.
 */
export function diffGraphs(
  previous: Pick<PageGraph | PageGraphBody, "captureId" | "source" | "blocks">,
  next: Pick<PageGraph | PageGraphBody, "blocks">,
): GraphChanges {
  const before = units(previous.blocks);
  const after = units(next.blocks);
  const byHash = new Map<string, Unit[]>();
  const byAddress = new Map<string, Unit>();
  for (const unit of before) {
    byHash.set(unit.hash, [...(byHash.get(unit.hash) ?? []), unit]);
    byAddress.set(unit.address, unit);
  }
  const matched = new Set<Unit>();
  const take = (unit: Unit | undefined) => {
    if (!unit || matched.has(unit)) return false;
    matched.add(unit);
    return true;
  };
  let unchanged = 0;
  let changed = 0;
  let added = 0;
  const pending: Unit[] = [];
  for (const unit of after) {
    const same = byAddress.get(unit.address);
    if (same?.hash === unit.hash && take(same)) unchanged += 1;
    else pending.push(unit);
  }
  for (const unit of pending) {
    if ((byHash.get(unit.hash) ?? []).some((candidate) => take(candidate))) unchanged += 1;
    else if (take(byAddress.get(unit.address))) changed += 1;
    else added += 1;
  }
  return {
    previousCaptureId: previous.captureId,
    previousRevision: previous.source.captureRevision,
    added,
    removed: before.length - matched.size,
    changed,
    unchanged,
  };
}
