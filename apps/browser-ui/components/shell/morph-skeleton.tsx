"use client";
import type { SkeletonBlock } from "../../lib/layout-profile";

/*
 * Content-aware skeleton for Morph loading (P14D amendment). Purely presentational and hidden
 * from assistive technology: the view announces progress once through a visually hidden live
 * region. Geometry comes from a remembered or semantic layout profile, so validated components
 * replace placeholders in place instead of pushing content around.
 */
const Line = ({ w, h }: { w?: string; h?: number }) => (
  <i
    className="mk-line"
    style={{ ...(w ? { width: w } : {}), ...(h ? { height: `${h}px` } : {}) }}
  />
);
const Lines = ({ n, last = "62%" }: { n: number; last?: string }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      // Static placeholders that never reorder.
      // biome-ignore lint/suspicious/noArrayIndexKey: fixed, content-free placeholders
      <Line key={i} {...(i === n - 1 ? { w: last } : {})} />
    ))}
  </>
);
const Heading = () => <Line w="34%" h={20} />;

function Block({ block }: { block: SkeletonBlock }) {
  const items = Math.max(2, Math.min(6, block.count ?? 4));
  switch (block.kind) {
    case "hero":
    case "hero-media":
      return (
        <div className="mk-hero" data-media={block.kind === "hero-media" || undefined}>
          <div className="mk-stack">
            <Line w="22%" h={10} />
            <Line w="86%" h={40} />
            <Line w="58%" h={40} />
            <div className="mk-stack mk-gap">
              <Lines n={3} last="70%" />
            </div>
          </div>
          {block.kind === "hero-media" && <i className="mk-box mk-hero-media" />}
        </div>
      );
    case "process":
      return (
        <div className="mk-stack">
          <Heading />
          <div className="mk-rail">
            {Array.from({ length: items }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed, content-free placeholders
              <i key={i} className="mk-box mk-pill" />
            ))}
          </div>
          <div className="mk-panel">
            <i className="mk-box mk-panel-media" />
            <div className="mk-stack">
              <Line w="40%" h={18} />
              <Lines n={4} />
            </div>
          </div>
        </div>
      );
    case "explorer":
      return (
        <div className="mk-stack">
          <Heading />
          <div className="mk-explorer">
            <div className="mk-stack">
              {Array.from({ length: items }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed, content-free placeholders
                <i key={i} className="mk-box mk-item" />
              ))}
            </div>
            <div className="mk-stack">
              <Line w="46%" h={18} />
              <Lines n={5} />
            </div>
          </div>
        </div>
      );
    case "cards":
      return (
        <div className="mk-stack">
          <Heading />
          <div className="mk-cards">
            {Array.from({ length: Math.min(items, 3) }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed, content-free placeholders
              <div key={i} className="mk-stack">
                <i className="mk-box mk-card-media" />
                <Line w="60%" h={16} />
                <Lines n={2} />
              </div>
            ))}
          </div>
        </div>
      );
    case "media":
      return (
        <div className="mk-stack">
          <Heading />
          <div className="mk-mediatext">
            <i className="mk-box mk-media" />
            <div className="mk-stack">
              <Lines n={5} />
            </div>
          </div>
        </div>
      );
    case "facts":
    case "table":
      return (
        <div className="mk-stack">
          <Heading />
          {Array.from({ length: 4 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed, content-free placeholders
            <div key={i} className="mk-row">
              <Line w="24%" />
              <Line w="52%" />
            </div>
          ))}
        </div>
      );
    case "disclosure":
    case "coverage":
      return <i className="mk-box mk-bar" />;
    default:
      return (
        <div className="mk-stack">
          <Heading />
          <Lines n={4} last="48%" />
        </div>
      );
  }
}

export function MorphSkeleton({
  blocks,
  offset = 0,
}: {
  blocks: readonly SkeletonBlock[];
  /** Blocks already replaced by validated components; keys stay stable as they leave. */
  offset?: number;
}) {
  return (
    <div className="mk" aria-hidden="true" data-testid="morph-skeleton">
      {blocks.slice(offset).map((block, i) => (
        <div
          // Position is identity: blocks only ever leave from the front as content arrives.
          // biome-ignore lint/suspicious/noArrayIndexKey: stable absolute position, never reordered
          key={`${offset + i}:${block.kind}`}
          className="mk-block"
          data-kind={block.kind}
          style={block.height ? { minHeight: `${block.height}px` } : undefined}
        >
          <Block block={block} />
        </div>
      ))}
    </div>
  );
}
