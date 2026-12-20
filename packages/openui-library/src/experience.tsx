import { type Item, resolveItem } from "@morph/action-engine";
import type { MediaAsset, MediaResult } from "@morph/contracts";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { fieldsOf, titleOf } from "./presentation.js";
import {
  collectionStat,
  column,
  formatValue,
  type Measure,
  type Order,
  rankItems,
} from "./statistics.js";
import { Cite, Fields, ScopeNote, sourceIndex, useScope, useSurface } from "./surface.js";

/*
 * Experience components (P14D). Synthesized text arrives already validated against its cited
 * evidence. Images come only from the trusted registry and are resolved by main into re-encoded
 * data URLs. Every component keeps evidence one click away.
 */

function useItems(ids: readonly string[]) {
  const { records, collections } = useSurface();
  return useMemo(
    () => ids.map((id) => resolveItem(records, id, collections)),
    [ids, records, collections],
  );
}
/** One chip per cited record: fields of the same record share its evidence number. */
function Cites({ items }: { items: readonly Item[] }) {
  const seen = new Set<string>();
  const unique = items.filter((item) => {
    const record = item.alias.split(".")[0] ?? item.alias;
    if (seen.has(record)) return false;
    seen.add(record);
    return true;
  });
  return (
    <span className="mu-cites">
      {unique.map((item) => (
        <Cite key={item.alias} item={item} />
      ))}
    </span>
  );
}
/** The captured passages behind a synthesized summary, collapsed by default. */
function Evidence({ items, open = false }: { items: readonly Item[]; open?: boolean }) {
  if (!items.length) return null;
  return (
    <details className="mu-evidence" open={open}>
      <summary>
        From the page · {items.length} {items.length === 1 ? "passage" : "passages"}
      </summary>
      {items.map((item) => (
        <p key={item.alias}>
          <Fields item={item} /> <Cite item={item} />
        </p>
      ))}
    </details>
  );
}

// ---------------------------------------------------------------- media
type MediaState =
  | { state: "loading" }
  | { state: "ready"; src: string; width: number; height: number }
  | { state: "unavailable"; reason: string };
function useAsset(id: string | undefined): { asset: MediaAsset | undefined; status: MediaState } {
  const { assets, media } = useSurface();
  const asset = id ? assets?.find((a) => a.id === id) : undefined;
  const [status, setStatus] = useState<MediaState>({ state: "loading" });
  useEffect(() => {
    let live = true;
    if (!asset || !media) {
      setStatus({ state: "unavailable", reason: asset ? "unsupported" : "unregistered" });
      return;
    }
    setStatus({ state: "loading" });
    media(asset.id)
      .then((result: MediaResult) => {
        if (!live) return;
        setStatus(
          result.status === "ready"
            ? { state: "ready", src: result.dataUrl, width: result.width, height: result.height }
            : { state: "unavailable", reason: result.reason },
        );
      })
      .catch(() => live && setStatus({ state: "unavailable", reason: "network" }));
    return () => {
      live = false;
    };
  }, [asset, media]);
  return { asset, status };
}
const ratio = (asset: MediaAsset | undefined) => {
  const w = asset?.media.naturalWidth || asset?.media.width || 4;
  const h = asset?.media.naturalHeight || asset?.media.height || 3;
  return Math.min(2.4, Math.max(0.6, w / h));
};
/** One registered image, with honest loading and failure states and an inspector. */
function MediaFrame({
  id,
  fit = "cover",
  inspectable = true,
  aspect,
}: {
  id: string;
  fit?: "cover" | "contain";
  inspectable?: boolean;
  /** A fixed frame ratio for thumbnails and cards; otherwise the image's own ratio. */
  aspect?: number;
}) {
  const { asset, status } = useAsset(id);
  const { open } = useSurface();
  const [zoom, setZoom] = useState(false);
  const label = asset?.media.alt || asset?.media.caption || "Source image";
  // The decoded image's own proportions once known, so a frame never letterboxes its image.
  const own =
    status.state === "ready" && status.width && status.height
      ? Math.min(2.4, Math.max(0.6, status.width / status.height))
      : ratio(asset);
  const shape = aspect ?? own;
  const style = { aspectRatio: String(shape), ["--ratio" as string]: String(shape) };
  if (status.state === "ready")
    return (
      <>
        <button
          type="button"
          className="mu-media"
          data-fit={fit}
          style={style}
          disabled={!inspectable}
          aria-label={`Inspect image: ${label}`}
          onClick={() => setZoom(true)}
        >
          <img src={status.src} alt={asset?.media.alt ?? ""} draggable={false} />
        </button>
        {zoom && asset && (
          <Lightbox asset={asset} src={status.src} onClose={() => setZoom(false)} />
        )}
      </>
    );
  return (
    <div
      className="mu-media"
      data-state={status.state}
      style={status.state === "loading" ? style : undefined}
      role="img"
      aria-label={label}
    >
      {status.state === "unavailable" && (
        <span>
          Image unavailable here
          {asset && (
            <button type="button" onClick={() => open(asset.alias)}>
              View in source ↗
            </button>
          )}
        </span>
      )}
    </div>
  );
}
function Caption({ asset }: { asset: MediaAsset }) {
  const { records, collections } = useSurface();
  const item = resolveItem(records, asset.alias, collections);
  const { caption, credit } = asset.media;
  return (
    <figcaption className="mu-caption">
      {caption && <span>{caption}</span>}
      {credit && <small>{credit}</small>}
      <Cite item={item} />
    </figcaption>
  );
}
function Lightbox({
  asset,
  src,
  onClose,
}: {
  asset: MediaAsset;
  src: string;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const { open } = useSurface();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className="mu-lightbox" role="dialog" aria-modal="true" aria-label="Image inspection">
      <button type="button" className="mu-lightbox-scrim" aria-label="Close" onClick={onClose} />
      <figure>
        <img src={src} alt={asset.media.alt ?? ""} />
        <Caption asset={asset} />
        <div className="mu-lightbox-actions">
          <button type="button" onClick={() => open(asset.alias)}>
            View in source ↗
          </button>
          <button type="button" ref={close} onClick={onClose}>
            Close
          </button>
        </div>
      </figure>
    </div>
  );
}
export function FigureView({ media }: { media: string }) {
  const { asset } = useAsset(media);
  return (
    <figure className="mu-figure">
      <MediaFrame id={media} fit="contain" />
      {asset && <Caption asset={asset} />}
    </figure>
  );
}
export function GalleryView({ media }: { media: string[] }) {
  const [index, setIndex] = useState(0);
  const current = media[index] ?? media[0] ?? "";
  const { asset } = useAsset(current);
  return (
    <div className="mu-gallery">
      <figure className="mu-figure">
        <MediaFrame id={current} fit="contain" key={current} />
        {asset && <Caption asset={asset} />}
      </figure>
      <div className="mu-thumbs" role="tablist" aria-label="Source images">
        {media.map((id, i) => (
          <button
            type="button"
            role="tab"
            key={id}
            aria-selected={i === index}
            aria-label={`Image ${i + 1} of ${media.length}`}
            onClick={() => setIndex(i)}
          >
            <MediaFrame id={id} inspectable={false} aspect={4 / 3} />
          </button>
        ))}
      </div>
    </div>
  );
}
export function MediaTextView({ media, children }: { media: string; children: ReactNode }) {
  const { asset } = useAsset(media);
  return (
    <div className="mu-mediatext">
      <figure className="mu-figure">
        <MediaFrame id={media} fit="contain" />
        {asset && <Caption asset={asset} />}
      </figure>
      <div className="mu-mediatext-body">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- editorial
export function HeroView({
  title,
  summary,
  ids,
  media,
}: {
  title: string;
  summary: string;
  ids: string[];
  media?: string | undefined;
}) {
  const items = useItems(ids);
  const { sources } = useSurface();
  const first = items[0];
  const source = (first && sources[sourceIndex(sources, first.record) - 1]) || sources[0];
  return (
    <header className="mu-hero" data-media={media ? "" : undefined}>
      <div className="mu-hero-text">
        {source && <small className="mu-eyebrow">{source.host}</small>}
        <h1>{title}</h1>
        <p>
          {summary} <Cites items={items} />
        </p>
      </div>
      {media && (
        <div className="mu-hero-media">
          <FigureView media={media} />
        </div>
      )}
    </header>
  );
}
const toneLabel = { note: "Note", key: "Key point", caution: "Caution" } as const;
export function InsightView({
  text,
  ids,
  tone,
}: {
  text: string;
  ids: string[];
  tone: keyof typeof toneLabel;
}) {
  const items = useItems(ids);
  return (
    <div className="mu-insight" data-tone={tone} role="note">
      <span className="mu-sr">{toneLabel[tone]}: </span>
      <p>
        {text} <Cites items={items} />
      </p>
    </div>
  );
}
export function FactsView({
  title,
  facts,
}: {
  title: string;
  facts: { label: string; id: string }[];
}) {
  const items = useItems(facts.map((f) => f.id));
  return (
    <section className="mu-facts">
      <h3>{title}</h3>
      <dl>
        {facts.map((fact, i) => {
          const item = items[i];
          if (!item) return null;
          const value = fieldsOf(item).length === 1 ? fieldsOf(item)[0]?.text : titleOf(item)?.text;
          return (
            <div key={fact.id}>
              <dt>{fact.label}</dt>
              <dd>
                {value ?? item.text} <Cite item={item} />
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
export function DisclosureView({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="mu-disclosure">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

// ---------------------------------------------------------------- interactive structures
type Topic = { title: string; summary: string; ids: string[]; media?: string | undefined };
function TopicDetail({ topic, index }: { topic: Topic; index?: number }) {
  const items = useItems(topic.ids);
  return (
    <div className="mu-detail">
      {topic.media && <FigureView media={topic.media} />}
      <div>
        <h4>
          {index !== undefined && <span className="mu-step-index">{index + 1}</span>}
          {topic.title}
        </h4>
        <p>
          {topic.summary} <Cites items={items} />
        </p>
        <Evidence items={items} />
      </div>
    </div>
  );
}
/** Roving focus for a list of tabs: arrows move, Home and End jump. */
function roving(count: number, index: number, set: (n: number) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? (index + 1) % count
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? (index - 1 + count) % count
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? count - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    set(next);
    const list = e.currentTarget.closest('[role="tablist"]');
    (list?.querySelectorAll<HTMLElement>('[role="tab"]')[next] as HTMLElement | undefined)?.focus();
  };
}
export function ProcessView({ title, steps }: { title: string; steps: Topic[] }) {
  const [index, setIndex] = useState(0);
  const id = useId();
  const step = steps[index] ?? steps[0];
  return (
    <section className="mu-process" style={{ ["--steps" as string]: steps.length }}>
      <h3>{title}</h3>
      <div className="mu-rail" role="tablist" aria-label={title}>
        {steps.map((s, i) => (
          <button
            type="button"
            role="tab"
            key={`${s.title}|${s.ids.join()}`}
            id={`${id}-tab-${i}`}
            aria-selected={i === index}
            aria-controls={`${id}-panel`}
            tabIndex={i === index ? 0 : -1}
            data-done={i < index || undefined}
            data-accent={(i % 5) + 2}
            onClick={() => setIndex(i)}
            onKeyDown={roving(steps.length, index, setIndex)}
          >
            <span className="mu-step-index">{i + 1}</span>
            <span>{s.title}</span>
          </button>
        ))}
      </div>
      {step && (
        <div
          className="mu-process-panel"
          role="tabpanel"
          id={`${id}-panel`}
          aria-labelledby={`${id}-tab-${index}`}
          data-accent={(index % 5) + 2}
          key={index}
        >
          <TopicDetail topic={step} index={index} />
          <div className="mu-process-nav">
            <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>
              ← Previous
            </button>
            <small>
              Stage {index + 1} of {steps.length}
            </small>
            <button
              type="button"
              disabled={index === steps.length - 1}
              onClick={() => setIndex(index + 1)}
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
export function ExplorerView({ title, topics }: { title: string; topics: Topic[] }) {
  const [index, setIndex] = useState(0);
  const id = useId();
  const topic = topics[index] ?? topics[0];
  return (
    <section className="mu-explorer">
      <h3>{title}</h3>
      <div className="mu-explorer-body">
        <div
          className="mu-explorer-list"
          role="tablist"
          aria-label={title}
          aria-orientation="vertical"
        >
          {topics.map((t, i) => (
            <button
              type="button"
              role="tab"
              key={`${t.title}|${t.ids.join()}`}
              id={`${id}-tab-${i}`}
              aria-selected={i === index}
              aria-controls={`${id}-panel`}
              tabIndex={i === index ? 0 : -1}
              onClick={() => setIndex(i)}
              onKeyDown={roving(topics.length, index, setIndex)}
            >
              <b>{t.title}</b>
              <small>{t.summary}</small>
            </button>
          ))}
        </div>
        {topic && (
          <div
            className="mu-explorer-panel"
            role="tabpanel"
            id={`${id}-panel`}
            aria-labelledby={`${id}-tab-${index}`}
            key={index}
          >
            <TopicDetail topic={topic} />
          </div>
        )}
      </div>
    </section>
  );
}
function Card({ topic }: { topic: Topic }) {
  const items = useItems(topic.ids);
  return (
    <article className="mu-topic-card">
      {/* The image keeps its own proportions: posters stay portrait, products square. */}
      {topic.media && <MediaFrame id={topic.media} fit="contain" />}
      <div>
        <h4>{topic.title}</h4>
        <p>
          {topic.summary} <Cites items={items} />
        </p>
      </div>
    </article>
  );
}
export function CardsView({ title, topics }: { title: string; topics: Topic[] }) {
  const cited = useItems(useMemo(() => topics.flatMap((t) => t.ids), [topics]));
  return (
    <section className="mu-cards">
      <h3>{title}</h3>
      <div className="mu-cards-grid">
        {topics.map((t) => (
          <Card key={`${t.title}|${t.ids.join()}`} topic={t} />
        ))}
      </div>
      <ScopeNote items={cited} />
    </section>
  );
}

// ---------------------------------------------------------------- planning (P14G)
/**
 * A local planning board: the user places each Topic into one of a few numbered groups ("Day 1",
 * "Day 2") or leaves it aside. The model names the group word and how many groups the objective
 * asks for; it never assigns, orders or schedules anything, so no time, distance or feasibility is
 * implied. Placement is the user's, held only in this view.
 */
export function PlannerView({
  title,
  lane,
  lanes,
  topics,
  notes = [],
}: {
  title: string;
  lane: string;
  lanes: number;
  topics: Topic[];
  notes?: Topic[];
}) {
  const id = useId();
  // Placement and order are the user's alone, kept on this device; every item keeps its citations.
  const [placed, setPlaced] = useState<Record<string, number>>({});
  const [order, setOrder] = useState<string[]>([]);
  // Clearing can be undone until the next placement (HIG: let people reverse recent actions).
  const [cleared, setCleared] = useState<{ placed: Record<string, number>; order: string[] }>();
  const count = Math.max(2, Math.min(5, Math.trunc(lanes)));
  const keyOf = (t: Topic) => `${t.title}|${t.ids.join()}`;
  const byKey = new Map(topics.map((t) => [keyOf(t), t]));
  const groups = Array.from({ length: count }, (_, i) => i + 1);
  const cited = useItems(
    useMemo(() => [...topics, ...notes].flatMap((t) => t.ids), [topics, notes]),
  );
  const laneKeys = (n: number) => order.filter((k) => placed[k] === n && byKey.has(k));
  const aside = topics.filter((t) => !placed[keyOf(t)]);
  const place = (t: Topic, n: number) => {
    const key = keyOf(t);
    setCleared(undefined);
    setPlaced((p) => {
      const next = { ...p };
      if (n) next[key] = n;
      else delete next[key];
      return next;
    });
    setOrder((o) => [...o.filter((k) => k !== key), ...(n ? [key] : [])]);
  };
  const move = (t: Topic, step: -1 | 1) => {
    const key = keyOf(t);
    const peers = laneKeys(placed[key] ?? 0);
    const other = peers[peers.indexOf(key) + step];
    if (!other) return;
    setOrder((o) => o.map((k) => (k === key ? other : k === other ? key : k)));
  };
  const item = (t: Topic, position?: { index: number; of: number }) => (
    <li key={keyOf(t)} className="mu-plan-item">
      <PlannerItem topic={t} />
      <div className="mu-plan-controls">
        <fieldset className="mu-plan-choice" aria-label={`Place ${t.title}`}>
          {[0, ...groups].map((n) => (
            <label key={n}>
              <input
                type="radio"
                name={`${id}-${keyOf(t)}`}
                checked={(placed[keyOf(t)] ?? 0) === n}
                onChange={() => place(t, n)}
              />
              <span>{n ? `${lane} ${n}` : "Not yet"}</span>
            </label>
          ))}
        </fieldset>
        {position && position.of > 1 && (
          <span className="mu-plan-move">
            <button
              type="button"
              aria-label={`Move ${t.title} up`}
              disabled={position.index === 0}
              onClick={() => move(t, -1)}
            >
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move ${t.title} down`}
              disabled={position.index === position.of - 1}
              onClick={() => move(t, 1)}
            >
              ↓
            </button>
          </span>
        )}
      </div>
    </li>
  );
  const total = topics.length - aside.length;
  return (
    <section className="mu-planner" aria-labelledby={`${id}-title`}>
      <div className="mu-plan-head">
        <h3 id={`${id}-title`}>{title}</h3>
        {total > 0 ? (
          <button
            type="button"
            className="mu-plan-clear"
            onClick={() => {
              setCleared({ placed, order });
              setPlaced({});
              setOrder([]);
            }}
          >
            Clear plan
          </button>
        ) : (
          cleared && (
            <button
              type="button"
              className="mu-plan-clear"
              onClick={() => {
                setPlaced(cleared.placed);
                setOrder(cleared.order);
                setCleared(undefined);
              }}
            >
              Undo clear
            </button>
          )
        )}
      </div>
      <p className="mu-plan-note">
        Place each item yourself. The page gives no times, distances or opening hours, so nothing
        here is scheduled for you.
      </p>
      <div className="mu-plan-lanes">
        {groups.map((n) => {
          const keys = laneKeys(n);
          return (
            <section key={n} className="mu-plan-lane" aria-label={`${lane} ${n}`}>
              <h4>
                {lane} {n} <small>{keys.length}</small>
              </h4>
              {keys.length ? (
                <ul>
                  {keys.map((k, index) => {
                    const t = byKey.get(k);
                    return t ? item(t, { index, of: keys.length }) : null;
                  })}
                </ul>
              ) : (
                <p className="mu-plan-empty">Nothing placed yet.</p>
              )}
            </section>
          );
        })}
      </div>
      {aside.length > 0 && (
        <section className="mu-plan-pool" aria-label="Not placed yet">
          <h4>
            To place <small>{aside.length}</small>
          </h4>
          <ul>{aside.map((t) => item(t))}</ul>
        </section>
      )}
      {notes.length > 0 && (
        <section className="mu-plan-notes" aria-label="Good to know">
          <h4>Good to know</h4>
          <ul>
            {notes.map((t) => (
              <li key={keyOf(t)} className="mu-plan-item">
                <PlannerItem topic={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <ScopeNote items={cited} />
    </section>
  );
}
function PlannerItem({ topic }: { topic: Topic }) {
  const items = useItems(topic.ids);
  return (
    <div className="mu-plan-body">
      {topic.media && <MediaFrame id={topic.media} fit="contain" />}
      <div>
        <b>{topic.title}</b>
        <p>
          {topic.summary} <Cites items={items} />
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- collection statistics
/** The column a field alias of one collection member names, over every captured record. */
function useColumn(collection: string, field: string | undefined) {
  const { records, collections } = useSurface();
  return useMemo(() => {
    const c = collections.find((x) => x.alias === collection);
    if (!c) return null;
    if (!field)
      return {
        c,
        items: c.records.map((_, i) => resolveItem(records, `${c.alias}:${i + 1}`, collections)),
      };
    const sample = resolveItem(records, field, collections);
    return { c, items: column(c, sample.label, Number(field.split(".")[1] ?? -1)) };
  }, [collection, field, records, collections]);
}
const measureLabel: Record<Measure, string> = {
  count: "Counted across",
  min: "Lowest of",
  max: "Highest of",
  total: "Total of",
  average: "Average of",
};
/** A statistic computed locally over the whole captured collection. The model names it only. */
export function StatView({
  label,
  collection,
  measure,
  field,
}: {
  label: string;
  collection: string;
  measure: Measure;
  field?: string | undefined;
}) {
  const data = useColumn(collection, field);
  const stat = data ? collectionStat(data.items, measure) : null;
  const scope = useScope(data?.items ?? []);
  if (!data || !stat)
    return (
      <div className="mu-stat">
        <span className="mu-stat-label">{label}</span>
        <small>Can't be computed from the values on this page.</small>
      </div>
    );
  const holder = stat.holder;
  const name = holder
    ? (titleOf({ ...holder, text: holder.record.text, value: null })?.text ??
      holder.record.text.split(" | ")[0])
    : null;
  return (
    <div className="mu-stat">
      <span className="mu-stat-value">{formatValue(stat.value, stat)}</span>
      <span className="mu-stat-label">{label}</span>
      <small>
        {measureLabel[measure]} the {stat.counted} {stat.counted === 1 ? "item" : "items"} Morph
        read{stat.skipped ? ` (${stat.skipped} without a comparable value)` : ""}
        {scope && scope.kind !== "complete" ? ". The page has more than Morph read." : "."}
        {holder && name ? (
          <>
            {" "}
            {name} <Cite item={holder} />
          </>
        ) : null}
      </small>
    </div>
  );
}
/** Records ordered by a numeric column across the whole captured collection. */
export function RankingView({
  title,
  collection,
  field,
  order,
  limit,
}: {
  title: string;
  collection: string;
  field: string;
  order: Order;
  limit: number;
}) {
  const data = useColumn(collection, field);
  const ranked = data ? rankItems(data.items, order, limit) : [];
  const scope = useScope(data?.items ?? []);
  return (
    <section className="mu-ranking">
      <h3>{title}</h3>
      {ranked.length ? (
        <ol>
          {ranked.map(({ item, number }) => (
            <li key={item.alias}>
              <span className="mu-ranking-name">
                {titleOf({ ...item, text: item.record.text, value: null })?.text ??
                  item.record.text.split(" | ")[0]}
              </span>
              <span className="mu-ranking-value">
                {formatValue(number, {
                  unit: item.value?.unit ?? null,
                  currency: item.value?.currency ?? null,
                  type: item.value?.type ?? null,
                })}
              </span>
              <Cite item={item} />
            </li>
          ))}
        </ol>
      ) : (
        <p role="status">Can't be computed from the values on this page.</p>
      )}
      <p className="mu-scope" role="note">
        {order === "highest" ? "Highest" : "Lowest"} {ranked.length} of {data?.items.length ?? 0}{" "}
        items Morph read, computed on this device.
        {scope && scope.kind !== "complete" ? " The page has more than Morph read." : ""}
      </p>
    </section>
  );
}
type Relation = { from: string; link: string; to: string; ids: string[] };
function RelationRow({ relation }: { relation: Relation }) {
  const items = useItems(relation.ids);
  return (
    <li>
      <span className="mu-node">{relation.from}</span>
      <span className="mu-edge">
        <small>{relation.link}</small>
      </span>
      <span className="mu-node">{relation.to}</span>
      <Cites items={items} />
    </li>
  );
}
export function RelationsView({ title, relations }: { title: string; relations: Relation[] }) {
  return (
    <section className="mu-relations">
      <h3>{title}</h3>
      <ul>
        {relations.map((r) => (
          <RelationRow key={`${r.from}|${r.link}|${r.to}`} relation={r} />
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- objective coverage
const statusLabel = {
  supported: "Covered",
  partial: "Partly covered",
  unsupported: "Not in what Morph read",
} as const;
/** The user's own requirements with the plan's validated coverage. No model text. */
export function CoverageView() {
  const { intent, requirements, records, collections } = useSurface();
  if (!requirements?.length) return null;
  return (
    <section className="mu-coverage" aria-label="Objective coverage">
      <h3>What this page answers</h3>
      <ul>
        {requirements.map((r) => {
          const plan = intent?.coverage?.find((c) => c.requirement === r.id);
          const status = plan?.status ?? (r.matched ? "partial" : "unsupported");
          const items = (plan?.evidence ?? []).flatMap((alias) => {
            try {
              return [resolveItem(records, alias, collections)];
            } catch {
              return [];
            }
          });
          return (
            <li key={r.id} data-status={status}>
              <span className="mu-status-dot" aria-hidden="true" />
              <span>{r.text}</span>
              <small>{statusLabel[status]}</small>
              <Cites items={items.slice(0, 3)} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
