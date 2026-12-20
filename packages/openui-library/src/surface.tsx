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
  type IntentDraft,
  type LocalCollection,
  type MediaAsset,
  type MediaResult,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import { createContext, type ReactNode, useContext, useState } from "react";
import { alignComparison, type ComparePair, collectionCount, sourceName } from "./comparison.js";
import { fieldsOf, measureOf, titleOf } from "./presentation.js";
import { collectionScope } from "./statistics.js";

/** Trusted source metadata from the pinned pack. Never model text. */
export interface SurfaceSource {
  key: SnapshotKey;
  title: string;
  host: string;
  /** The page was only partly captured (P14F corrections). */
  partial?: boolean;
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
  /** The trusted media registry of the pinned pack (P14D). */
  assets?: readonly MediaAsset[];
  /** Resolves one registered asset through main. Absent where media cannot be loaded. */
  media?: (asset: string) => Promise<MediaResult>;
  /** Validated plan intent and the pack's objective requirements, for Coverage. */
  intent?: IntentDraft;
  requirements?: readonly { id: string; text: string; matched: number }[];
}
export const Surface = createContext<SurfaceState | null>(null);
export function useSurface() {
  const state = useContext(Surface);
  if (!state) throw new Error("Missing Morph surface");
  return state;
}
export function sourceIndex(sources: SurfaceSource[], record: Evidence) {
  return sources.findIndex((s) => sameSnapshot(s.key, record.reference)) + 1;
}
/**
 * A citation chip. Its label is the evidence number shown in the Sources panel (or the member
 * number of a collection record), prefixed by the source number in workspaces.
 */
export function Cite({ item }: { item: Item }) {
  const { inspect, sources } = useSurface();
  const source = sources.length > 1 ? sourceIndex(sources, item.record) : 0;
  const number = item.alias.startsWith("c")
    ? `#${item.alias.split(":")[1] ?? ""}`
    : (item.alias.slice(1).split(".")[0] ?? "");
  return (
    <button
      type="button"
      className="mu-cite"
      title={`Inspect ${sources[source ? source - 1 : 0]?.host ?? "source"} · evidence ${number}`}
      data-source={source || undefined}
      aria-label={`Inspect source ${source ? `${source} ` : ""}${item.alias}`}
      onClick={() => inspect(item.alias)}
    >
      {source ? `S${source}·${number}` : number}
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
export function Fields({ item, omitTitle = false }: { item: Item; omitTitle?: boolean }) {
  const lead = titleOf(item);
  if (!lead) return <>{item.text}</>;
  const rest = fieldsOf(item).filter((f) => f.index !== lead.index);
  return (
    <>
      {!omitTitle && <span className="mu-lead">{lead.text}</span>}
      {rest.length > 0 && (
        <span className="mu-meta">
          {rest.map((f) => (
            <span key={f.key} className="mu-field" title={f.generic ? f.label : undefined}>
              {!f.text.toLowerCase().endsWith(` ${f.label.toLowerCase()}`) && (
                <span className="mu-label" data-generic={f.generic || undefined}>
                  {f.label}
                </span>
              )}
              <span>{f.text}</span>
            </span>
          ))}
        </span>
      )}
    </>
  );
}

function DataTable({ rows, comparison }: { rows: Item[]; comparison: boolean }) {
  // Columns are identified by their visible label, so one heading never appears twice. A row whose
  // every value repeats its own label is the page's header captured as a row: it is not repeated
  // under the real header (the record stays available through its citation elsewhere).
  const column = (label: string) => label.trim().toLowerCase();
  const entries = rows.flatMap((item) => {
    const fields = fieldsOf(item);
    const cells = fields.length
      ? fields
      : [{ key: "text", label: "Text", text: item.text, numeric: false }];
    const header = cells.length > 1 && cells.every((f) => column(f.text) === column(f.label));
    if (header && rows.length > 1) return [];
    const byLabel = new Map<string, (typeof cells)[number]>();
    for (const f of cells) if (!byLabel.has(column(f.label))) byLabel.set(column(f.label), f);
    return [{ item, cells: byLabel }];
  });
  const columns = new Map(
    entries.flatMap((e) => Array.from(e.cells, ([key, f]) => [key, f.label] as const)),
  );
  return (
    <div className="mu-table">
      <table>
        <caption className="mu-sr">{comparison ? "Source comparison" : "Captured records"}</caption>
        <thead>
          <tr>
            {Array.from(columns, ([key, label]) => (
              <th key={key} scope="col">
                {label}
              </th>
            ))}
            <th scope="col">Evidence</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(({ item, cells }) => (
            <tr key={item.alias}>
              {Array.from(columns.keys(), (key) => {
                const field = cells.get(key);
                return (
                  <td key={key} data-numeric={field?.numeric || undefined}>
                    {field?.text ?? <span title="Not captured">—</span>}
                  </td>
                );
              })}
              <td>
                <Cite item={item} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Single({ name, id }: { name: string; id: string }) {
  const { records, collections, open, sources } = useSurface();
  const item = resolveItem(records, id, collections);
  const cite = <Cite item={item} />;
  switch (name) {
    case "Citation":
      return (
        <span className="mu-reference">
          <Cite item={item} /> {titleOf(item)?.text ?? item.text.slice(0, 100)}
        </span>
      );
    case "Heading": {
      const text = titleOf(item)?.text ?? item.text;
      if (text.length <= 110)
        return (
          <h2>
            {text} {cite}
          </h2>
        );
      // A model may bind Heading to an entire paragraph. Keep the excerpt verbatim,
      // using only context from that same pinned record to title it.
      const subject = [...item.record.headings]
        .reverse()
        .concat(sources[sourceIndex(sources, item.record) - 1]?.title ?? "")
        .find((s) => s.trim() && s.length <= 110);
      if (!subject)
        return (
          <p>
            {text} {cite}
          </p>
        );
      return (
        <header className="mu-intro">
          <h2>
            {subject} {cite}
          </h2>
          <details>
            <summary>Read excerpt</summary>
            <p>{text}</p>
          </details>
        </header>
      );
    }
    case "Metric":
      return (
        <div className="mu-card">
          <small>{measureOf(item).label}</small>
          <b>{measureOf(item).subject}</b>
          <strong>
            {item.text} {cite}
          </strong>
        </div>
      );
    case "SourcePreview":
      return (
        <blockquote>
          <Fields item={item} /> {cite}
        </blockquote>
      );
    case "OpenSource":
      return (
        <button type="button" onClick={() => open(id)}>
          Open {item.target ? new URL(item.target).hostname : "source"} ↗
        </button>
      );
    default:
      // Captured code keeps its exact text, layout and a monospaced, scrollable block (P14F).
      if (item.record.kind === "code")
        return (
          <figure className="mu-code">
            <pre>
              <code>{item.text}</code>
            </pre>
            <figcaption>{cite}</figcaption>
          </figure>
        );
      return (
        <p>
          <Fields item={item} /> {cite}
        </p>
      );
  }
}
function Chart({ rows, line }: { rows: Item[]; line: boolean }) {
  const values = numeric(rows);
  const measures = rows.map(measureOf);
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const y = (n: number) => 110 - 100 * ((n - min) / (max - min || 1));
  const points = values.map((n, i) => ({ x: 48 + ((i + 0.5) * 280) / rows.length, y: y(n) }));
  const tick = (n: number) =>
    new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4, notation: "compact" }).format(
      n,
    );
  const meaningful =
    new Set(values).size > 1 &&
    new Set(measures.map((m) => m.label)).size === 1 &&
    new Set(measures.map((m) => m.subject)).size > 1;
  return (
    <figure>
      <h4>{meaningful ? measures[0]?.label : "Captured values"}</h4>
      {meaningful && (
        <svg
          viewBox="0 0 336 133"
          role="img"
          aria-label={line ? "Line chart with values below" : "Bar chart with values below"}
        >
          <title>Source values in listed order</title>
          {Array.from(new Set([min, 0, max])).map((n) => (
            <g key={n}>
              <text x="41" y={y(n) + 3} textAnchor="end">
                {tick(n)}
              </text>
              <path d={`M48 ${y(n)}H328`} stroke="currentColor" opacity={n === 0 ? ".42" : ".16"} />
            </g>
          ))}
          {line && (
            <polyline
              fill="none"
              stroke="var(--morph-chart-2)"
              strokeWidth="2"
              points={points.map((p) => `${p.x},${p.y}`).join(" ")}
            />
          )}
          {points.map(({ x, y: top }, i) => (
            <g key={rows[i]?.alias}>
              <title>
                {measures[i]?.subject} · {rows[i]?.text}
              </title>
              {line ? (
                <circle cx={x} cy={top} r="3.5" fill="var(--morph-chart-2)" />
              ) : (
                <rect
                  rx="2"
                  x={x - 70 / rows.length}
                  y={Math.min(top, y(0))}
                  width={140 / rows.length}
                  height={Math.abs(y(0) - top)}
                  fill="var(--morph-chart-3)"
                />
              )}
              {(rows.length <= 12 || i % 3 === 0) && (
                <text textAnchor="middle" x={x} y="125">
                  {i + 1}
                </text>
              )}
            </g>
          ))}
        </svg>
      )}
      <figcaption>
        {rows.map((row, i) => (
          <p key={row.alias}>
            <span>{i + 1}</span>
            <span>
              {measures[i]?.subject}
              {!meaningful &&
                measures[i]?.subject !== measures[i]?.label &&
                ` · ${measures[i]?.label}`}
            </span>
            <b>{row.text}</b>
            <Cite item={row} />
          </p>
        ))}
      </figcaption>
    </figure>
  );
}
// Generic structural names ("heading", "paragraph") say nothing a reader needs.
const GENERIC_LABEL =
  /^(?:heading|paragraph|text|list|records?|link|image|quote|table|code|item)$/i;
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
      {label && !GENERIC_LABEL.test(item.label) && <b className="mu-lead">{item.label}</b>}
      <Fields item={item} /> <Cite item={item} />
    </p>
  );
  const kept = unmatched + ambiguous;
  // P14G: the same honesty in plain words. Similar points are not proven the same, and a
  // suggested match the evidence does not support is never shown side by side.
  const summary = [
    aligned.length > 0 &&
      `${aligned.length} ${aligned.length === 1 ? "topic" : "topics"} in common`,
    related.length > 0 &&
      `${related.length} similar ${related.length === 1 ? "point" : "points"}, not proven the same`,
    kept > 0 &&
      `${kept} suggested ${kept === 1 ? "match" : "matches"} not supported, so kept apart`,
  ].filter(Boolean);
  return (
    <div className="mu-table">
      <table>
        <caption>
          Side by side · {summary.length ? summary.join(" · ") : "each source in its own column"}
        </caption>
        <thead>
          <tr>
            {aligned.length > 0 && <th scope="col">Topic</th>}
            {columns.map((n) => (
              <th key={n} scope="col" title={sources[n - 1]?.host}>
                S{n} · {sourceName(sources, n)}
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
                    {cell ? cell.map((item) => cite(item, false)) : "Not stated in this source"}
                  </td>
                );
              })}
            </tr>
          ))}
          {related.map((row) => (
            <tr key={[...row.cells.values()].map((i) => i.alias).join("|")} data-relation="related">
              {aligned.length > 0 && (
                <th scope="row">
                  Similar<small>{row.terms.join(", ")}</small>
                </th>
              )}
              {columns.map((n) => {
                const item = row.cells.get(n);
                return (
                  <td key={n} data-unpaired={item ? undefined : ""}>
                    {!aligned.length && <small>Similar · {row.terms.join(", ")}</small>}
                    {item ? cite(item, true) : "No matching point"}
                  </td>
                );
              })}
            </tr>
          ))}
          {separate.size > 0 && (
            <tr data-relation="separate">
              <td colSpan={columns.length + Number(aligned.length > 0)}>
                <div className="mu-separate">
                  {Array.from(separate, ([n, items]) => (
                    <section key={n}>
                      <h4 title={sources[n - 1]?.host}>
                        Only in S{n} · {sourceName(sources, n)}
                      </h4>
                      {items.map((item) => cite(item, true))}
                    </section>
                  ))}
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
/**
 * The scope of cited collection records, computed locally: a sample of a larger captured
 * collection, or a capture that stopped before the page did. Never model text (P14F).
 */
export function useScope(items: readonly Item[]) {
  const { collections, sources } = useSurface();
  for (const c of collections) {
    const members = new Set(
      items
        .filter(
          (item) =>
            item.alias.startsWith(`${c.alias}:`) ||
            (item.record.reference.blockId === c.host &&
              item.record.reference.unit !== "block" &&
              sameSnapshot(c.key, item.record.reference)),
        )
        .map((item) => item.record.reference.evidenceId),
    );
    if (!members.size) continue;
    const source = sources.find((s) => sameSnapshot(s.key, c.key));
    return collectionScope({
      shown: members.size,
      held: c.records.length,
      limited: c.limited,
      partialPage: !!source?.partial,
    });
  }
  return null;
}
export function ScopeNote({ items }: { items: readonly Item[] }) {
  const scope = useScope(items);
  if (!scope || scope.kind === "complete") return null;
  return (
    <p className="mu-scope" role="note">
      {scope.text}
    </p>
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
  // Every expanded collection states what is shown of what Morph read from the page.
  const count = collection && (
    <p className="mu-count" role="status">
      {collectionCount({
        shown: rows.length,
        held: items.length,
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
  return (
    <>
      <Rows name={name} rows={rows} />
      {name !== "Article" && <ScopeNote items={items} />}
    </>
  );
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
  // The count reads as a footnote of the collection it describes.
  return (
    <div className="mu-counted">
      <Rows name={name} rows={rows} />
      {count}
    </div>
  );
}
function Rows({ name, rows }: { name: string; rows: Item[] }) {
  const { sources, query, update } = useSurface();
  if (name.endsWith("Chart")) return <Chart rows={rows} line={name === "LineChart"} />;
  if (name === "ComparisonTable" && sources.length > 1) return <Comparison rows={rows} />;
  if (name.endsWith("Table"))
    return <DataTable rows={rows} comparison={name === "ComparisonTable"} />;
  const titles = rows.map(
    (item) => titleOf(item)?.text ?? item.text.split(/(?<=[.!?])\s/)[0] ?? item.text,
  );
  return (
    <div className={`mu-${name}`}>
      {rows.map((item, index) => {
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
              <summary>
                {titles[index]}
                {titles.indexOf(titles[index] ?? "") !== index && ` · ${index + 1}`}
              </summary>
              <p>
                <Fields item={item} omitTitle={fieldsOf(item).length > 1} /> {cite}
              </p>
            </details>
          );
        if (name === "Selection")
          return (
            <div className="mu-choice" key={item.alias}>
              <label>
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
                <span>
                  <Fields item={item} />
                </span>
              </label>
              {cite}
            </div>
          );
        if (name === "Article")
          return item.record.kind === "heading" ? (
            <h3 key={item.alias}>{body}</h3>
          ) : (
            <p key={item.alias}>{body}</p>
          );
        return (
          <article key={item.alias}>
            <div>{body}</div>
          </article>
        );
      })}
    </div>
  );
}
export function QueryBar({ children }: { children: ReactNode }) {
  const { query, update } = useSurface();
  const active = !!query.search || query.filter !== "all" || query.sort !== "source";
  return (
    <fieldset className="mu-toolbar" aria-label="Record controls">
      {children}
      <button
        type="button"
        disabled={!active}
        onClick={() => update({ search: "", filter: "all", sort: "source" })}
      >
        Reset
      </button>
    </fieldset>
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
          data-active={!!query.search}
          value={query.search}
          onChange={(e) => update({ search: e.target.value })}
        />
      );
    case "RecordFilter":
      return (
        <select
          aria-label="Filter records"
          data-active={query.filter !== "all"}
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
          data-active={query.sort !== "source"}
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
              ? `S${p.label} · ${sourceName(sources, p.label)}`
              : p.label}
          </button>
        ))}
      </div>
      <div className="mu-panel" key={index}>
        {panels[index]?.body}
      </div>
    </div>
  );
}
