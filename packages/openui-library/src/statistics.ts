import type { Item } from "@morph/action-engine";
import type { Evidence, LocalCollection } from "@morph/contracts";
import { normalizeLabel } from "./comparison.js";

/*
 * Collection statistics and scope (P14F corrections). Everything here is computed locally and
 * deterministically from the records the renderer holds. A model chooses which statistic to
 * show and how to label it, but never supplies a value: it cannot turn a representative sample
 * into a page-wide claim.
 */

/** What a list of shown or cited records stands for. */
export type ScopeKind = "complete" | "partial" | "sample" | "filtered";
export interface ScopeInput {
  /** Distinct collection records shown or cited. */
  shown: number;
  /** Records of the collection held locally (captured). */
  held: number;
  /** The capture stopped before the end of the collection. */
  limited: boolean;
  /** The page itself was only partly captured. */
  partialPage: boolean;
  /** A local search or filter reduced the shown records. */
  filtered?: boolean;
  /** Plural noun for the records, e.g. "records". */
  noun?: string;
}
export function collectionScope(input: ScopeInput): { kind: ScopeKind; text: string } {
  const { shown, held, limited, partialPage, filtered = false, noun = "records" } = input;
  const more = limited || partialPage;
  const tail = more ? " The page has more than Morph read." : "";
  if (filtered)
    return {
      kind: "filtered",
      text: `${shown} of the ${held} ${noun} Morph read match your search or filter.${tail}`,
    };
  if (shown < held)
    return {
      kind: "sample",
      text: `A sample of ${shown} of the ${held} ${noun} Morph read.${tail}`,
    };
  return more
    ? {
        kind: "partial",
        text: `All ${held} ${noun} Morph read. The page has more than Morph read.`,
      }
    : { kind: "complete", text: `All ${held} ${noun} on the page.` };
}

export type Measure = "count" | "min" | "max" | "total" | "average";
export type Order = "highest" | "lowest";
const additive = new Set(["number", "currency", "quantity"]);
// Ordinal or identifying values are ordered but never summed or averaged.
const ordinal = /\b(?:rank|ranking|position|place|no|number|id|year|date|#)\b|#/i;

/** One numeric column of a collection, found by the label of a field of one of its records. */
export function column(collection: LocalCollection, label: string | null, index: number): Item[] {
  const wanted = label ? normalizeLabel(label) : null;
  const items: Item[] = [];
  collection.records.forEach((record: Evidence, i) => {
    if (record.reference.presence === "removed") return;
    const at = wanted
      ? record.fields.findIndex((f) => f.label && normalizeLabel(f.label) === wanted)
      : -1;
    const field = record.fields[at >= 0 ? at : index];
    if (!field?.text?.trim()) return;
    items.push({
      alias: `${collection.alias}:${i + 1}`,
      record,
      text: field.text,
      label: field.label ?? record.kind,
      value: field.value ?? null,
      target: record.reference.target,
    });
  });
  return items;
}

/** Values comparable with the first usable one: same type, unit and currency, exact numbers. */
export function comparable(items: Item[]): { item: Item; number: number }[] {
  const usable = items.filter(
    ({ value, record }) =>
      !!value &&
      value.number !== null &&
      Number.isFinite(value.number) &&
      value.numberMax === null &&
      !value.qualifier &&
      record.confidence !== "ambiguous" &&
      ["number", "currency", "percent", "quantity"].includes(value.type),
  );
  const first = usable[0]?.value;
  if (!first) return [];
  return usable
    .filter(
      ({ value }) =>
        value?.type === first.type &&
        value.unit === first.unit &&
        value.currency === first.currency,
    )
    .map((item) => ({ item, number: item.value?.number as number }));
}

export interface StatResult {
  measure: Measure;
  value: number;
  /** The record holding the minimum or maximum. */
  holder: Item | null;
  /** Records the value was computed over, and records skipped as not comparable. */
  counted: number;
  skipped: number;
  unit: string | null;
  currency: string | null;
  type: string | null;
}
/** Whether a total or average of this column means anything. */
export function additiveColumn(items: Item[]) {
  const first = comparable(items)[0]?.item;
  return !!first?.value && additive.has(first.value.type) && !ordinal.test(first.label);
}
export function collectionStat(items: Item[], measure: Measure): StatResult | null {
  if (measure === "count")
    return {
      measure,
      value: items.length,
      holder: null,
      counted: items.length,
      skipped: 0,
      unit: null,
      currency: null,
      type: null,
    };
  const values = comparable(items);
  if (!values.length) return null;
  if ((measure === "total" || measure === "average") && !additiveColumn(items)) return null;
  const first = values[0]?.item.value;
  const pick = (better: (a: number, b: number) => boolean) =>
    values.reduce((best, v) => (better(v.number, best.number) ? v : best));
  const total = values.reduce((sum, v) => sum + v.number, 0);
  const chosen =
    measure === "max" ? pick((a, b) => a > b) : measure === "min" ? pick((a, b) => a < b) : null;
  return {
    measure,
    value: chosen ? chosen.number : measure === "total" ? total : total / values.length,
    holder: chosen?.item ?? null,
    counted: values.length,
    skipped: items.length - values.length,
    unit: first?.unit ?? null,
    currency: first?.currency ?? null,
    type: first?.type ?? null,
  };
}
/** Records ordered by a numeric column, ties kept in page order. */
export function rankItems(items: Item[], order: Order, limit: number) {
  return comparable(items)
    .map((v, i) => ({ ...v, i }))
    .sort((a, b) => (order === "highest" ? b.number - a.number : a.number - b.number) || a.i - b.i)
    .slice(0, limit)
    .map(({ item, number }) => ({ item, number }));
}
export function formatValue(
  value: number,
  meta: { unit: string | null; currency: string | null; type: string | null },
) {
  const digits = Number.isInteger(value) ? 0 : 1;
  if (meta.type === "currency" && meta.currency)
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency: meta.currency }).format(
        value,
      );
    } catch {
      // Fall through to a plain number.
    }
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
  return meta.type === "percent" ? `${number}%` : meta.unit ? `${number} ${meta.unit}` : number;
}
