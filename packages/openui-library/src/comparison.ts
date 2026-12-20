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
/**
 * Points the semantic plan proposed for comparison whose evidence also shares a distinctive
 * term. They are related, not proven equivalent, so each keeps its own label and a source
 * without a point on the row is not marked absent.
 */
export interface RelatedRow {
  /** One item per participating source, each with its own label and evidence. */
  cells: Map<number, Item>;
  /** The distinctive words both sides share, as written in the evidence. */
  terms: string[];
}
export interface Alignment {
  /** Labels cited by two or more sources, in first-cited order. */
  aligned: AlignedRow[];
  /** Plan pairings corroborated by the evidence, in first-cited order. */
  related: RelatedRow[];
  /** Every other cited item, kept in its own source's column with its own label. */
  separate: Map<number, Item[]>;
  /** Plan pairings left separate: no shared distinctive term, or a source would hold two points. */
  unmatched: number;
  ambiguous: number;
}
/** A validated `compare` relationship from the semantic plan, between two evidence aliases. */
export interface ComparePair {
  left: string;
  right: string;
}

const stop = new Set(
  "the and for with that this from into its are was were has have had not but can each your you our their there these those which when where what how why who will would should could also than then them they use used using via per any all one two more most such other only own same both".split(
    " ",
  ),
);
const strip = (word: string) =>
  word.endsWith("sses")
    ? word.slice(0, -2)
    : word.endsWith("ies") && word.length > 4
      ? `${word.slice(0, -3)}y`
      : /(?:ing|er|ed)$/.test(word) && word.replace(/(?:ing|er|ed)$/, "").length >= 4
        ? word.replace(/(?:ing|er|ed)$/, "")
        : word.endsWith("s") && !word.endsWith("ss") && word.length > 3
          ? word.slice(0, -1)
          : word.endsWith("e") && word.length > 4
            ? word.slice(0, -1)
            : word;
// Light suffix stripping, repeated until stable so "renderers", "renderer" and "render" agree.
const stem = (word: string): string => {
  const next = strip(word);
  return next === word ? word : stem(next);
};
/**
 * Content terms of a text, by stem, each with the first word that produced it: camel case and
 * punctuation split, stop words removed, light suffix stripping.
 */
export function wordsOf(text: string) {
  const words = new Map<string, string>();
  for (const word of text
    .normalize("NFKC")
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u))
    if (word.length >= 3 && !stop.has(word) && !words.has(stem(word))) words.set(stem(word), word);
  return words;
}
export const terms = (text: string) => new Set(wordsOf(text).keys());
// A record alias for an item: e3 for e3 and e3.1. Collection members have none, because the plan
// only relates records it was sent.
const recordAlias = (alias: string) => (alias.startsWith("e") ? alias.split(".")[0] : null);

/**
 * Aligns comparison items across sources (AD-46, AD-47, AD-49). Equivalence is proven only by
 * the same label after normalization: those rows mark a source without the label as absent.
 * A plan `compare` pairing between two sources becomes a related row only when both points are
 * cited here and their evidence shares a distinctive term (one no more than half of the cited
 * points use) that appears in at least one of their labels. A proposal alone never aligns
 * anything. A group of pairings that would give one source two points is ambiguous and stays
 * separate. Values are never created: each cell holds only cited items, which keep their
 * source references.
 */
export function alignComparison(
  items: readonly Item[],
  sourceOf: (item: Item) => number,
  pairs: readonly ComparePair[] = [],
) {
  const grid = new Map<string, AlignedRow>();
  const sourceByItem = new Map<Item, number>();
  for (const item of items) {
    const source = sourceOf(item);
    if (source < 1) throw new Error("Comparison evidence must belong to a source");
    sourceByItem.set(item, source);
    const key = normalizeLabel(item.label);
    const row = grid.get(key) ?? { label: item.label, cells: new Map<number, Item[]>() };
    row.cells.set(source, [...(row.cells.get(source) ?? []), item]);
    grid.set(key, row);
  }
  const aligned = [...grid.values()].filter((row) => row.cells.size > 1);
  const rest = [...grid.values()]
    .filter((row) => row.cells.size === 1)
    .flatMap((row) => [...row.cells.values()].flat());

  // Distinctive terms: those used by at most half of all cited points (at least two).
  const vocabulary = new Map<Item, { label: Set<string>; all: Map<string, string> }>();
  const frequency = new Map<string, number>();
  for (const item of items) {
    const label = wordsOf(item.label);
    const all = new Map([...wordsOf(item.text), ...label]);
    vocabulary.set(item, { label: new Set(label.keys()), all });
    for (const term of all.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }
  const limit = Math.max(2, Math.floor(items.length / 2));
  // Shared distinctive words, as the evidence writes them; none unless one touches a label.
  const shared = (a: Item, b: Item) => {
    const x = vocabulary.get(a);
    const y = vocabulary.get(b);
    if (!x || !y) return [];
    const common = [...x.all.keys()].filter(
      (t) => y.all.has(t) && (frequency.get(t) ?? 0) <= limit,
    );
    if (!common.some((t) => x.label.has(t) || y.label.has(t))) return [];
    return common.map((t) => (y.label.has(t) ? y.all.get(t) : x.all.get(t)) ?? t).sort();
  };

  // Accepted pairings join points into groups; each group must hold one point per source.
  const byAlias = new Map<string, Item[]>();
  for (const item of rest) {
    const alias = recordAlias(item.alias);
    if (alias) byAlias.set(alias, [...(byAlias.get(alias) ?? []), item]);
  }
  const parent = new Map<Item, Item>();
  const find = (item: Item): Item => {
    const up = parent.get(item) ?? item;
    if (up === item) return item;
    const root = find(up);
    parent.set(item, root);
    return root;
  };
  const evidence = new Map<Item, string[]>();
  let unmatched = 0;
  const seen = new Set<string>();
  for (const { left, right } of pairs) {
    const key = [left, right].sort().join("|");
    if (left === right || seen.has(key)) continue;
    seen.add(key);
    const a = byAlias.get(left);
    const b = byAlias.get(right);
    // Only pairings between two cited, otherwise unaligned points from different sources count.
    if (!a || !b) continue;
    let joined = false;
    for (const x of a)
      for (const y of b) {
        const found = sourceByItem.get(x) !== sourceByItem.get(y) ? shared(x, y) : [];
        if (!found.length) continue;
        joined = true;
        parent.set(find(x), find(y));
        evidence.set(x, [...(evidence.get(x) ?? []), ...found]);
        evidence.set(y, [...(evidence.get(y) ?? []), ...found]);
      }
    if (!joined) unmatched++;
  }
  const groups = new Map<Item, Item[]>();
  for (const item of rest)
    if (evidence.has(item)) groups.set(find(item), [...(groups.get(find(item)) ?? []), item]);
  const related: RelatedRow[] = [];
  const grouped = new Set<Item>();
  let ambiguous = 0;
  for (const members of groups.values()) {
    const cells = new Map<number, Item>();
    for (const item of members) cells.set(sourceByItem.get(item) ?? 0, item);
    if (cells.size !== members.length) {
      ambiguous++;
      continue;
    }
    for (const item of members) grouped.add(item);
    related.push({
      cells: new Map([...cells].sort(([a], [b]) => a - b)),
      terms: [...new Set(members.flatMap((m) => evidence.get(m) ?? []))].sort(),
    });
  }
  const separate = new Map<number, Item[]>();
  for (const item of rest)
    if (!grouped.has(item)) {
      const n = sourceByItem.get(item) ?? 0;
      separate.set(n, [...(separate.get(n) ?? []), item]);
    }
  return { aligned, related, separate, unmatched, ambiguous } satisfies Alignment;
}

/**
 * The honest count line for a locally expanded collection (AD-46, AD-47; consumer wording P14G).
 * It says what is shown of what Morph read, and when the page holds more than was read. Which
 * passages were sent for the plan is listed in Sources, not in the result.
 */
export function collectionCount(counts: { shown: number; held: number; limited: boolean }) {
  const { shown, held, limited } = counts;
  const items = held === 1 ? "item" : "items";
  return [
    shown === held ? `Showing all ${held} ${items}` : `Showing ${shown} of ${held} ${items}`,
    ...(limited ? [`the page has more; Morph read the first ${held}`] : []),
  ].join(" · ");
}

/**
 * A source's short name for comparison headings (P14H): its page title without the site suffix
 * ("Pluto - Wikipedia" is "Pluto"), else its host. Two pages from one site stay distinguishable.
 */
export function sourceName(sources: readonly { title: string; host: string }[], n: number) {
  const short = (title: string) => {
    const parts = title.split(/\s+[-–—|]\s+/);
    return (parts.length > 1 ? parts.slice(0, -1).join(" - ") : title).trim();
  };
  const source = sources[n - 1];
  if (!source) return "source";
  let name = short(source.title);
  // Never let shortening make two sources look the same.
  if (sources.some((other, i) => i !== n - 1 && short(other.title) === name)) name = source.title;
  if (name.trim().length < 2) name = source.host;
  return name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name;
}
