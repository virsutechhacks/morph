import {
  expandCollection,
  type Item,
  numeric,
  type Query,
  queryItems,
  resolveItem,
} from "@morph/action-engine";
import {
  type Evidence,
  type LocalCollection,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import { createContext, type ReactNode, useContext, useState } from "react";
import { alignComparison, type ComparePair, collectionCount } from "./comparison.js";

/** Trusted source metadata from the pinned pack. Never model text. */
export interface SurfaceSource {
  key: SnapshotKey;
  title: string;
  host: string;
}
export interface SurfaceState {
  records: Evidence[];
  sources: SurfaceSource[];
  collections: LocalCollection[];
  /** Validated `compare` pairings from the semantic plan, used only to propose related rows. */
  pairs?: readonly ComparePair[];
  canSelect: boolean;
  query: Query;
  update: (patch: Partial<Query>) => void;
  inspect: (alias: string) => void;
  open: (alias: string) => void;
  load: () => void;
}
export const Surface = createContext<SurfaceState | null>(null);
function useSurface() {
  const state = useContext(Surface);
  if (!state) throw new Error("Missing Morph surface");
  return state;
}
function sourceIndex(sources: SurfaceSource[], record: Evidence) {
  return sources.findIndex((s) => sameSnapshot(s.key, record.reference)) + 1;
}
function Cite({ item }: { item: Item }) {
  const { inspect, sources } = useSurface();
  const source = sources.length > 1 ? sourceIndex(sources, item.record) : 0;
  const label = item.alias.startsWith("c") ? `#${item.alias.split(":")[1]}` : item.alias.slice(1);
  return (
    <button
      type="button"
      className="mu-cite"
      data-source={source || undefined}
      aria-label={`Inspect source ${source ? `${source} ` : ""}${item.alias}`}
      onClick={() => inspect(item.alias)}
    >
      {source ? `S${source} · ${label}` : label}
    </button>
  );
}
/** Title and host of a numbered source, from the pinned snapshot metadata. */
export function SourceHeading({ source }: { source: number }) {
  const { sources } = useSurface();
  const info = sources[source - 1];
  return (
    <header className="mu-source">
      <span className="mu-source-index">S{source}</span>
      <h3>{info?.title || info?.host || `Source ${source}`}</h3>
      {info && <small>{info.host}</small>}
    </header>
  );
}
// Separators and glue such as "|" or "·" are captured page text but carry no meaning alone.
const glue = /^[\p{P}\p{S}\s]*$/u;
function Fields({ item }: { item: Item }) {
  const fields = item.alias.includes(".")
    ? []
    : item.record.fields.filter((f) => f.text?.trim() && !glue.test(f.text));
  if (fields.length < 2) return <>{item.text}</>;
  const lead = fields.find((f) => f.url) ?? fields[0];
  return (
    <>
      <span className="mu-lead">{lead?.text}</span>
      <span className="mu-meta">
        {fields
          .filter((f) => f !== lead)
          .map((f, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fields are fixed per captured record.
            <span key={i}>
              {f.label && f.labelSource !== "generated" ? `${f.label} ` : ""}
              {f.text}
            </span>
          ))}
      </span>
    </>
  );
}
export function Single({ name, id }: { name: string; id: string }) {
  const { records, collections, open } = useSurface();
  const item = resolveItem(records, id, collections);
  const cite = <Cite item={item} />;
  switch (name) {
    case "Citation":
      return cite;
    case "Heading":
      return (
        <h2>
          {item.text} {cite}
        </h2>
      );
    case "Metric":
      return (
        <div className="mu-card">
          <small>{item.label}</small>
          <strong>
            {item.text} {cite}
          </strong>
        </div>
      );
    case "SourcePreview":
      return (
        <blockquote>
          <small>{item.label}</small>
          {item.text} {cite}
        </blockquote>
      );
    case "OpenSource":
      return (
        <button type="button" onClick={() => open(id)}>
          Open {item.target ? new URL(item.target).hostname : "source"} ↗
        </button>
      );
    default:
      return (
        <p>
          {item.text} {cite}
        </p>
      );
  }
}
function Chart({ rows, line }: { rows: Item[]; line: boolean }) {
  const values = numeric(rows);
  const scale = Math.max(...values.map(Math.abs)) || 1;
  const points = values.map((n, i) => ({
    x: (300 * (i + 0.5)) / rows.length,
    y: 80 - 70 * (n / scale),
  }));
  return (
    <figure>
      <svg
        viewBox="0 0 300 160"
        role="img"
        aria-label={line ? "Line chart with values below" : "Bar chart with values below"}
      >
        <title>Source values in listed order</title>
        <path d="M0 80H300" stroke="currentColor" opacity=".35" />
        {line && (
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            points={points.map((p) => `${p.x},${p.y}`).join(" ")}
          />
        )}
        {points.map(({ x, y }, i) =>
          line ? (
            <circle key={rows[i]?.alias} cx={x} cy={y} r="3" fill="currentColor" />
          ) : (
            <rect
              key={rows[i]?.alias}
              x={x - 80 / rows.length}
              y={Math.min(y, 80)}
              width={160 / rows.length}
              height={Math.abs(80 - y)}
              fill="currentColor"
            />
          ),
        )}
      </svg>
      <figcaption>
        {rows.map((row) => (
          <p key={row.alias}>
            {row.label} · {row.text} <Cite item={row} />
          </p>
        ))}
      </figcaption>
    </figure>
  );
}
// Rows align only on labels two or more sources share (equivalent), or on plan pairings the
// evidence corroborates (related, each point keeping its own label). Sources often name the same
// topic differently, so every other cited point is listed per source instead of marked absent.
function Comparison({ rows }: { rows: Item[] }) {
  const { sources, pairs } = useSurface();
  const columns = sources.map((_, i) => i + 1);
  const { aligned, related, separate, unmatched, ambiguous } = alignComparison(
    rows,
    (item) => sourceIndex(sources, item.record),
    pairs,
  );
  const cite = (item: Item, label: boolean) => (
    <p key={item.alias}>
      {label && <b className="mu-lead">{item.label}</b>}
      {item.text} <Cite item={item} />
    </p>
  );
  const kept = unmatched + ambiguous;
  const summary = [
    aligned.length > 0 && `${aligned.length} shared ${aligned.length === 1 ? "label" : "labels"}`,
    related.length > 0 &&
      `${related.length} related ${related.length === 1 ? "pair" : "pairs"}, not proven equivalent`,
    kept > 0 && `${kept} proposed ${kept === 1 ? "pairing" : "pairings"} kept separate`,
  ].filter(Boolean);
  return (
    <div className="mu-table">
      <table>
        <caption>
          Source comparison ·{" "}
          {summary.length ? summary.join(" · ") : "each source in its own column"}
        </caption>
        <thead>
          <tr>
            <th>Attribute</th>
            {columns.map((n) => (
              <th key={n} scope="col">
                S{n} · {sources[n - 1]?.host}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {aligned.map((row) => (
            <tr key={row.label} data-relation="equivalent">
              <th scope="row">{row.label}</th>
              {columns.map((n) => {
                const cell = row.cells.get(n);
                return (
                  <td key={n} data-missing={cell ? undefined : ""}>
                    {cell ? cell.map((item) => cite(item, false)) : "Not in captured evidence"}
                  </td>
                );
              })}
            </tr>
          ))}
          {related.map((row) => (
            <tr key={[...row.cells.values()].map((i) => i.alias).join("|")} data-relation="related">
              <th scope="row">
                Related
                <small>Shared terms: {row.terms.join(", ")}</small>
              </th>
              {columns.map((n) => {
                const item = row.cells.get(n);
                return (
                  <td key={n} data-unpaired={item ? undefined : ""}>
                    {item ? cite(item, true) : "No paired point"}
                  </td>
                );
              })}
            </tr>
          ))}
          {separate.size > 0 && (
            <tr data-relation="separate">
              <th scope="row">{aligned.length || related.length ? "Other points" : "Points"}</th>
              {columns.map((n) => (
                <td key={n}>{separate.get(n)?.map((item) => cite(item, true))}</td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Collection({ name, ids }: { name: string; ids: string[] }) {
  const { records, collections, query } = useSurface();
  const alias = ids.length === 1 && ids[0]?.startsWith("c") ? ids[0] : null;
  const items = alias
    ? expandCollection(collections, alias)
    : ids.map((id) => resolveItem(records, id, collections));
  const rows = ["Article", "BarChart", "LineChart", "Timeline"].includes(name)
    ? items
    : queryItems(items, query);
  const collection = alias ? collections.find((c) => c.alias === alias) : undefined;
  const sent = new Set(records.map((r) => JSON.stringify(r.reference)));
  // Every expanded collection states what is shown, held locally and sent to the model.
  const count = collection && (
    <p className="mu-count" role="status">
      {collectionCount({
        shown: rows.length,
        held: items.length,
        sent: collection.records.filter((r) => sent.has(JSON.stringify(r.reference))).length,
        limited: collection.limited,
      })}
    </p>
  );
  if (!rows.length)
    return (
      <>
        {count}
        <p role="status">No matching records</p>
      </>
    );
  if (count) return <CountedCollection count={count} name={name} rows={rows} />;
  return <Rows name={name} rows={rows} />;
}
function CountedCollection({
  count,
  name,
  rows,
}: {
  count: ReactNode;
  name: string;
  rows: Item[];
}) {
  return (
    <>
      {count}
      <Rows name={name} rows={rows} />
    </>
  );
}
function Rows({ name, rows }: { name: string; rows: Item[] }) {
  const { sources, query, update } = useSurface();
  if (name.endsWith("Chart")) return <Chart rows={rows} line={name === "LineChart"} />;
  if (name === "ComparisonTable" && sources.length > 1) return <Comparison rows={rows} />;
  if (name.endsWith("Table"))
    return (
      <div className="mu-table">
        <table>
          <caption>{name === "ComparisonTable" ? "Source comparison" : "Captured records"}</caption>
          <thead>
            <tr>
              <th>Field</th>
              <th>Source value</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.alias}>
                <th scope="row">{item.label}</th>
                <td>{item.text}</td>
                <td>
                  <Cite item={item} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <div className={`mu-${name}`}>
      {rows.map((item) => {
        const cite = <Cite item={item} />;
        const selected = query.selected.includes(item.alias);
        const body = (
          <>
            <Fields item={item} /> {cite}
          </>
        );
        if (name === "Accordion")
          return (
            <details key={item.alias}>
              <summary>{item.label}</summary>
              <p>{body}</p>
            </details>
          );
        if (name === "Selection")
          return (
            <label key={item.alias}>
              <input
                type="checkbox"
                checked={selected}
                onChange={() =>
                  update({
                    selected: selected
                      ? query.selected.filter((a) => a !== item.alias)
                      : [...query.selected, item.alias],
                  })
                }
              />
              {body}
            </label>
          );
        if (name === "Article") return <p key={item.alias}>{body}</p>;
        return (
          <article key={item.alias}>
            <small>{item.label}</small>
            {body}
          </article>
        );
      })}
    </div>
  );
}
export function Control({ name }: { name: string }) {
  const { query, update, load, canSelect } = useSurface();
  switch (name) {
    case "Search":
      return (
        <input
          type="search"
          maxLength={160}
          aria-label="Search records"
          placeholder="Search records"
          value={query.search}
          onChange={(e) => update({ search: e.target.value })}
        />
      );
    case "RecordFilter":
      return (
        <select
          aria-label="Filter records"
          value={query.filter}
          onChange={(e) => update({ filter: e.target.value as Query["filter"] })}
        >
          <option value="all">All records</option>
          <option value="links">With links</option>
          {canSelect && <option value="selected">Selected</option>}
        </select>
      );
    case "RecordSort":
      return (
        <select
          aria-label="Sort records"
          value={query.sort}
          onChange={(e) => update({ sort: e.target.value as Query["sort"] })}
        >
          <option value="source">Source order</option>
          <option value="ascending">A–Z</option>
          <option value="descending">Z–A</option>
        </select>
      );
    default:
      return (
        <button type="button" onClick={load}>
          Load more
        </button>
      );
  }
}
export function Panels({ panels }: { panels: { label: string | number; body: ReactNode }[] }) {
  const [index, setIndex] = useState(0);
  const { sources } = useSurface();
  return (
    <div>
      <div className="mu-tabs">
        {panels.map((p, i) => (
          <button
            type="button"
            key={p.label}
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
          >
            {typeof p.label === "number"
              ? `S${p.label} · ${sources[p.label - 1]?.host ?? "source"}`
              : p.label}
          </button>
        ))}
      </div>
      {panels[index]?.body}
    </div>
  );
}
