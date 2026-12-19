import { type Item, numeric, type Query, queryItems, resolveItem } from "@morph/action-engine";
import type { Evidence } from "@morph/contracts";
import { createContext, type ReactNode, useContext, useState } from "react";

export interface SurfaceState {
  records: Evidence[];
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
function Cite({ item }: { item: Item }) {
  const { inspect } = useSurface();
  return (
    <button
      type="button"
      className="mu-cite"
      aria-label={`Inspect source ${item.alias}`}
      onClick={() => inspect(item.alias)}
    >
      {item.alias.slice(1)}
    </button>
  );
}
export function Single({ name, id }: { name: string; id: string }) {
  const { records, open } = useSurface();
  const item = resolveItem(records, id);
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
export function Collection({ name, ids }: { name: string; ids: string[] }) {
  const { records, query, update } = useSurface();
  const items = ids.map((id) => resolveItem(records, id));
  const rows = ["Article", "BarChart", "LineChart", "Timeline"].includes(name)
    ? items
    : queryItems(items, query);
  if (!rows.length) return <p role="status">No matching records</p>;
  if (name.endsWith("Chart")) return <Chart rows={rows} line={name === "LineChart"} />;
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
            {item.text} {cite}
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
export function Panels({ panels }: { panels: { label: string; body: ReactNode }[] }) {
  const [index, setIndex] = useState(0);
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
            {p.label}
          </button>
        ))}
      </div>
      {panels[index]?.body}
    </div>
  );
}
