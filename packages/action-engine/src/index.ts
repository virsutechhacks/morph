import type { ContextPack, Evidence, LocalCollection, TypedValue } from "@morph/contracts";
import { evidenceAlias, itemAlias } from "@morph/contracts";

export interface Item {
  alias: string;
  record: Evidence;
  text: string;
  label: string;
  value: TypedValue | null;
  target: string | null;
}
function member(record: Evidence | undefined, alias: string): Item {
  if (!record || record.reference.presence === "removed" || !record.text.trim())
    throw new Error("Unknown evidence");
  return {
    alias,
    record,
    text: record.text,
    label: record.table?.rowLabel ?? record.headings.at(-1) ?? record.kind,
    value: null,
    target: record.reference.target,
  };
}
/** Every renderer-held record of one collection, addressed as c1:1, c1:2 and so on. */
export function expandCollection(collections: readonly LocalCollection[], alias: string): Item[] {
  const collection = collections.find((c) => c.alias === alias);
  if (!collection) throw new Error("Unknown collection");
  return collection.records.map((record, i) => member(record, `${alias}:${i + 1}`));
}
export function resolveItem(
  records: readonly Evidence[],
  alias: string,
  collections: readonly LocalCollection[] = [],
): Item {
  if (itemAlias.parse(alias).startsWith("c")) {
    const [name, index] = alias.split(":");
    return member(collections.find((c) => c.alias === name)?.records[Number(index) - 1], alias);
  }
  const [id, offset] = evidenceAlias.parse(alias).slice(1).split(".");
  const record = records[Number(id) - 1];
  if (!record || record.reference.presence === "removed") throw new Error("Unknown evidence");
  const field = offset === undefined ? null : record.fields[Number(offset)];
  const text = field === null ? record.text : field?.text;
  if (!text?.trim()) throw new Error("Empty evidence");
  return {
    alias,
    record,
    text,
    label: field?.label ?? record.table?.rowLabel ?? record.headings.at(-1) ?? record.kind,
    value: field?.value ?? null,
    target: field === null ? record.reference.target : (field?.url ?? null),
  };
}

export function numeric(items: Item[]) {
  const first = items[0]?.value;
  return items.map(({ value, record }) => {
    if (
      !value ||
      !first ||
      value.number === null ||
      !Number.isFinite(value.number) ||
      value.numberMax !== null ||
      value.qualifier ||
      record.confidence === "ambiguous" ||
      record.reference.presence !== "present" ||
      !["number", "currency", "percent", "quantity"].includes(value.type) ||
      value.type !== first.type ||
      value.unit !== first.unit ||
      value.currency !== first.currency
    )
      throw new Error("Incomparable evidence");
    return value.number;
  });
}

export interface Query {
  search: string;
  filter: "all" | "links" | "selected";
  sort: "source" | "ascending" | "descending";
  selected: string[];
}
export const initialQuery: Query = { search: "", filter: "all", sort: "source", selected: [] };
export function queryItems(items: Item[], q: Query) {
  const matches = items.filter(
    (item) =>
      item.text.toLowerCase().includes(q.search.trim().toLowerCase()) &&
      (q.filter === "all" ||
        (q.filter === "links" ? !!item.target : q.selected.includes(item.alias))),
  );
  if (q.sort === "source") return matches;
  return matches.sort(
    (a, b) =>
      a.text.localeCompare(b.text, undefined, { numeric: true }) *
      (q.sort === "ascending" ? 1 : -1),
  );
}

export function destination(
  pack: ContextPack,
  alias: string,
  kind: "source" | "target",
  collections: readonly LocalCollection[] = [],
) {
  const item = resolveItem(pack.records, alias, collections);
  const ref = item.record.reference;
  const url = kind === "source" ? ref.locator : item.target;
  if (
    !url ||
    ref.presence !== "present" ||
    !pack.sources.some((s) => s.key.snapshotId === ref.snapshotId && s.url === ref.url)
  )
    throw new Error("Unavailable destination");
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    (kind === "source" && url.split("#")[0] !== ref.url.split("#")[0])
  )
    throw new Error("Unsafe destination");
  return url;
}
