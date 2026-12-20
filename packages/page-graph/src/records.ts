import {
  captureLimits,
  type GraphLink,
  type IdentityConfidence,
  type IdentityStrategy,
  type RawBlock,
  type TypedValue,
  type ValueType,
} from "@morph/contracts";
import { hash64 } from "./text.js";
import { canonicalIdentity } from "./url.js";
import { dominantType, typeValue } from "./values.js";

type RawRecords = Extract<RawBlock, { kind: "records" }>;
type RawField = RawRecords["records"][number]["fields"][number];
type Role = RawField["role"];

export interface DatasetCleaner {
  text(value: string): string;
  link(href: string, text: string): GraphLink | null;
}

export interface ShapedValue {
  text: string;
  value: TypedValue;
  url: string | null;
  datetime: string | null;
}

export interface ShapedRecord {
  key: string;
  keySource: "attribute" | "link" | "pos-in-set" | "content";
  slotKey: string | null;
  posInSet: number | null;
  virtualOffset: number | null;
  identityStrategy: IdentityStrategy;
  identityConfidence: IdentityConfidence;
  contentHash: string;
  title: string | null;
  url: string | null;
  values: (ShapedValue | null)[];
}

export interface ShapedDataset {
  fields: {
    key: string;
    label: string;
    labelSource: "markup" | "class-name" | "generated";
    role: Role;
    type: ValueType;
  }[];
  records: ShapedRecord[];
  /** Number of records whose candidate attribute or link key collided and fell back. */
  keyCollisions: number;
}

interface Merged {
  role: Role;
  label: string | null;
  labelSource: RawField["labelSource"];
  text: string;
  url: string | null;
  datetime: string | null;
}

const ROLE_NAMES: Record<Role, string> = {
  text: "Text",
  link: "Link",
  heading: "Title",
  time: "Time",
  image: "Image",
};

/** Human label from a page-provided name (itemprop, aria-label or class token). */
function humanLabel(label: string): string {
  const words = label
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0]?.toUpperCase() + words.slice(1) : "";
}

/**
 * Aligns record fields by their structural path, keeps fields present in a meaningful share of
 * records, labels and types them, and gives each record a stable identity: a unique attribute
 * key, else its unique primary link, else its content.
 */
export function shapeDataset(
  raw: RawRecords,
  clean: DatasetCleaner,
  lang: string | null,
): ShapedDataset {
  const merged: Map<string, Merged>[] = raw.records.map((record) => {
    const fields = new Map<string, Merged>();
    for (const field of record.fields) {
      const text = clean.text(field.text);
      const link = field.href ? clean.link(field.href, text) : null;
      const existing = fields.get(field.path);
      if (existing) {
        if (text) existing.text = existing.text ? `${existing.text} ${text}` : text;
        existing.url ??= link?.url ?? null;
        existing.datetime ??= field.datetime;
        continue;
      }
      fields.set(field.path, {
        role: field.role,
        label: field.label,
        labelSource: field.labelSource,
        text,
        url: link?.url ?? null,
        datetime: field.datetime,
      });
    }
    for (const [path, value] of fields) if (!value.text && !value.url) fields.delete(path);
    return fields;
  });

  // P14G: a card variant (a featured product) can wrap the same field differently, giving it a
  // path of its own. A field moves into the more frequent path with the same markup label and
  // role when no record has both, so two distinct fields with one label (a was and a now price)
  // are never merged, and a record only ever keeps its own value.
  const count = new Map<string, number>();
  const groups = new Map<string, string[]>();
  for (const fields of merged)
    for (const [path, field] of fields) {
      const n = count.get(path) ?? 0;
      count.set(path, n + 1);
      if (n || !field.label) continue;
      const key = `${field.role}\u0000${field.label}`;
      groups.set(key, [...(groups.get(key) ?? []), path]);
    }
  const together = (a: string, b: string) => merged.some((f) => f.has(a) && f.has(b));
  const home = new Map<string, string>();
  for (const paths of groups.values()) {
    if (paths.length < 2) continue;
    const ranked = [...paths].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
    for (const path of ranked) {
      const best = ranked.find(
        (candidate) =>
          candidate !== path &&
          (count.get(candidate) ?? 0) > (count.get(path) ?? 0) &&
          !home.has(candidate) &&
          !together(path, candidate),
      );
      if (best) home.set(path, best);
    }
  }
  for (const fields of merged)
    for (const [path, target] of home) {
      const field = fields.get(path);
      if (field && !fields.has(target)) {
        fields.set(target, field);
        fields.delete(path);
      }
    }

  const order: string[] = [];
  const frequency = new Map<string, number>();
  for (const fields of merged)
    for (const path of fields.keys()) {
      if (!frequency.has(path)) order.push(path);
      frequency.set(path, (frequency.get(path) ?? 0) + 1);
    }
  const minimum = merged.length >= 5 ? Math.ceil(merged.length * 0.2) : 1;
  let kept = order.filter((path) => (frequency.get(path) ?? 0) >= minimum);
  if (kept.length > captureLimits.maxRecordFields) {
    const top = new Set(
      [...kept]
        .sort((a, b) => (frequency.get(b) ?? 0) - (frequency.get(a) ?? 0))
        .slice(0, captureLimits.maxRecordFields),
    );
    kept = kept.filter((path) => top.has(path));
  }

  const used = new Map<string, number>();
  const fields = kept.map((path) => {
    const sample = merged.find((fields) => fields.has(path))?.get(path);
    const role = sample?.role ?? "text";
    const named = humanLabel(sample?.label ?? "");
    const base = named || ROLE_NAMES[role];
    const labelSource = !named
      ? ("generated" as const)
      : sample?.labelSource === "class"
        ? ("class-name" as const)
        : ("markup" as const);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return { key: path, label: n === 1 ? base : `${base} ${n}`, labelSource, role };
  });

  const shaped = merged
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => kept.some((path) => record.has(path)))
    .map(({ record, index }) => {
      const values = kept.map((path): ShapedValue | null => {
        const field = record.get(path);
        if (!field) return null;
        return {
          text: field.text,
          value: typeValue(field.text, { lang, datetime: field.datetime }),
          url: field.url,
          datetime: field.datetime,
        };
      });
      const present = kept
        .map((path) => record.get(path))
        .filter((field): field is Merged => field !== undefined);
      const heading = present.find((field) => field.role === "heading");
      // The primary link is a titled link, never a timestamp or image link.
      const primary =
        (heading?.url ? heading : null) ??
        present
          .filter((field) => field.role === "link" && field.url && field.text)
          .reduce<Merged | null>(
            (best, field) => (!best || field.text.length > best.text.length ? field : best),
            null,
          );
      const titled = heading ?? primary;
      const rawRec = raw.records[index];
      // Hash the record's own non-empty `(path, text, url, datetime)` fields sorted by path rather
      // than the positional `values` array so dataset-wide optional column fluctuations during
      // infinite-scroll growth never invalidate unchanged records' content hashes.
      const canonicalFields = [...record.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([path, field]) => [path, field.text, field.url, field.datetime]);
      return {
        rawKey: rawRec?.key ?? null,
        slotKey: rawRec?.slotKey ?? null,
        posInSet: rawRec?.posInSet ?? null,
        virtualOffset: rawRec?.virtualOffset ?? null,
        contentHash: hash64(JSON.stringify(canonicalFields)),
        title: titled?.text || null,
        url: titled?.url ?? primary?.url ?? null,
        values,
      };
    });

  const countsOf = <T extends string | number>(keys: (T | null)[]) => {
    const seen = new Map<T, number>();
    for (const key of keys) if (key !== null) seen.set(key, (seen.get(key) ?? 0) + 1);
    return seen;
  };
  const attributeCounts = countsOf(shaped.map((r) => r.rawKey));
  const linkKeys = shaped.map((r) => (r.url ? canonicalIdentity(r.url) : null));
  const linkCounts = countsOf(linkKeys);
  const posKeys = shaped.map((r) => r.posInSet);
  const posCounts = countsOf(posKeys);
  const contentSeen = new Map<string, number>();
  let keyCollisions = 0;

  const records = shaped.map((record, i): ShapedRecord => {
    const { rawKey, ...rest } = record;
    const attrCount = rawKey !== null ? (attributeCounts.get(rawKey) ?? 0) : 0;
    if (rawKey !== null && attrCount === 1) {
      return {
        ...rest,
        key: rawKey,
        keySource: "attribute",
        identityStrategy: "attribute",
        identityConfidence: "strong",
      };
    }
    const attrCollided = rawKey !== null && attrCount > 1;
    const linkKey = linkKeys[i] ?? null;
    const linkCount = linkKey !== null ? (linkCounts.get(linkKey) ?? 0) : 0;
    if (linkKey !== null && linkCount === 1) {
      if (attrCollided) keyCollisions += 1;
      return {
        ...rest,
        key: linkKey,
        keySource: "link",
        identityStrategy: "link",
        identityConfidence: attrCollided ? "structural" : "strong",
      };
    }
    const linkCollided = linkKey !== null && linkCount > 1;
    const posKey = posKeys[i] ?? null;
    if (posKey !== null && (posCounts.get(posKey) ?? 0) === 1) {
      if (attrCollided || linkCollided) keyCollisions += 1;
      return {
        ...rest,
        key: `pos:${posKey}`,
        keySource: "pos-in-set",
        identityStrategy: "pos-in-set",
        identityConfidence: attrCollided || linkCollided ? "ambiguous" : "structural",
      };
    }
    if (attrCollided || linkCollided) keyCollisions += 1;
    const occurrence = (contentSeen.get(record.contentHash) ?? 0) + 1;
    contentSeen.set(record.contentHash, occurrence);
    return {
      ...rest,
      key: `${record.contentHash}:${occurrence}`,
      keySource: "content",
      identityStrategy: "content-scoped",
      // Repeated identical records or collided explicit keys are marked honestly rather than merged.
      identityConfidence:
        attrCollided || linkCollided || occurrence > 1 ? "ambiguous" : "structural",
    };
  });

  return {
    fields: fields.map((field, i) => ({
      ...field,
      type: dominantType(
        records.flatMap((record) => {
          const value = record.values[i];
          return value?.text ? [value.value] : [];
        }),
      ),
    })),
    records,
    keyCollisions,
  };
}
