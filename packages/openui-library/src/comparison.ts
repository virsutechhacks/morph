import type { Item } from "@morph/action-engine";

/**
 * The only equivalence MORPH accepts between attributes of different sources: the same label
 * after Unicode, case and whitespace normalization. Synonyms or paraphrases are never matched,
 * because nothing in the evidence establishes that they mean the same thing.
 */
export const normalizeLabel = (label: string) =>
  label.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export interface AlignedRow {
  label: string;
  /** Items per source number. A source without an item on a shared row is genuinely absent. */
  cells: Map<number, Item[]>;
}
export interface Alignment {
  /** Labels cited by two or more sources, in first-cited order. */
  aligned: AlignedRow[];
  /** Every other cited item, kept in its own source's column with its own label. */
  separate: Map<number, Item[]>;
}

/**
 * Aligns comparison items across sources (AD-46, verified under AD-47). A row forms only where
 * two or more sources cite the same label. Everything else stays separate and is never marked
 * missing, because a differently named topic is not evidence of absence. Values are never
 * created: each cell holds only cited items, which keep their source references.
 */
export function alignComparison(items: readonly Item[], sourceOf: (item: Item) => number) {
  const grid = new Map<string, AlignedRow>();
  for (const item of items) {
    const source = sourceOf(item);
    if (source < 1) throw new Error("Comparison evidence must belong to a source");
    const key = normalizeLabel(item.label);
    const row = grid.get(key) ?? { label: item.label, cells: new Map<number, Item[]>() };
    row.cells.set(source, [...(row.cells.get(source) ?? []), item]);
    grid.set(key, row);
  }
  const aligned = [...grid.values()].filter((row) => row.cells.size > 1);
  const separate = new Map<number, Item[]>();
  for (const row of grid.values())
    if (row.cells.size === 1)
      for (const [n, cell] of row.cells) separate.set(n, [...(separate.get(n) ?? []), ...cell]);
  return { aligned, separate } satisfies Alignment;
}

/**
 * The honest count line for a locally expanded collection (AD-46, AD-47). It separates what the
 * renderer shows, what it holds from the pinned snapshot and what was sent to the model.
 */
export function collectionCount(counts: {
  shown: number;
  held: number;
  sent: number;
  limited: boolean;
}) {
  const { shown, held, sent, limited } = counts;
  const records = held === 1 ? "record" : "records";
  return [
    shown === held
      ? `${held} captured ${records}`
      : `Showing ${shown} of ${held} captured ${records}`,
    `${sent} sent to the model`,
    ...(limited ? [`more were captured; the first ${held} are shown`] : []),
  ].join(" · ");
}
