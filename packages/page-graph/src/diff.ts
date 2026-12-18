import type { GraphBlock, GraphChanges, PageGraph } from "@morph/contracts";
import type { PageGraphBody } from "./build.js";

interface Unit {
  id: string;
  address: string;
  hash: string;
}

/** Evidence units: whole blocks, except tables and datasets, which count per row and record. */
function units(blocks: GraphBlock[]): Unit[] {
  return blocks.flatMap((block): Unit[] => {
    if (block.kind === "table")
      return block.rows.map((row, i) => ({
        id: row.id,
        address: `${block.address}/row[${i + 1}]`,
        hash: row.contentHash,
      }));
    if (block.kind === "dataset")
      return block.records.map((record) => ({
        id: record.id,
        address: `${block.address}/record[${record.key}]`,
        hash: record.contentHash,
      }));
    return [{ id: block.id, address: block.address, hash: `${block.kind}:${block.contentHash}` }];
  });
}

/**
 * Compares two captures of the same page instance, in three passes so that a weaker match never
 * claims a unit a stronger one needs:
 *  1. the same evidence id is the same unchanged unit (ids are content-addressed per scope);
 *  2. identical content elsewhere is the unit moved, so it is unchanged too;
 *  3. different content at a previous unit's position is that unit edited.
 * Everything else is added or removed.
 */
export function diffGraphs(
  previous: Pick<PageGraph | PageGraphBody, "captureId" | "source" | "blocks">,
  next: Pick<PageGraph | PageGraphBody, "blocks">,
): GraphChanges {
  const before = units(previous.blocks);
  const after = units(next.blocks);
  const byId = new Map(before.map((unit) => [unit.id, unit]));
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
  const moved: Unit[] = [];
  for (const unit of after) {
    if (take(byId.get(unit.id))) unchanged += 1;
    else moved.push(unit);
  }
  const edited: Unit[] = [];
  for (const unit of moved) {
    if ((byHash.get(unit.hash) ?? []).some((candidate) => take(candidate))) unchanged += 1;
    else edited.push(unit);
  }
  for (const unit of edited) {
    if (take(byAddress.get(unit.address))) changed += 1;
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
