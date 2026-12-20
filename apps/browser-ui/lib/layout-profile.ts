import { type ContextPack, type MorphEvent, mediaRegistry } from "@morph/contracts";

/*
 * Skeleton geometry for Morph loading (P14D amendment). A layout profile is only the structure of
 * a validated interface: the kind and measured height of each top-level block. It never holds
 * page text, evidence or model output. Profiles are remembered per page (origin and path, hashed)
 * in this viewer's renderer storage, so the next Morph of the same page opens with the geometry
 * it will most likely have. Without one, geometry comes from the known semantic structure: the
 * plan's pattern, stages and media and the pack's registered images.
 */
export type BlockKind =
  | "hero"
  | "hero-media"
  | "section"
  | "media"
  | "process"
  | "explorer"
  | "cards"
  | "facts"
  | "table"
  | "disclosure"
  | "coverage";
export interface SkeletonBlock {
  kind: BlockKind;
  /** Measured pixel height of the rendered block, when remembered. */
  height?: number;
  /** Items in a process rail, navigator list or card grid. */
  count?: number;
}
export interface LayoutProfile {
  version: 1;
  blocks: SkeletonBlock[];
}

const KEY = "morph.layouts.v1";
const MAX_PAGES = 40;
const MAX_BLOCKS = 16;
const kinds = new Set<BlockKind>([
  "hero",
  "hero-media",
  "section",
  "media",
  "process",
  "explorer",
  "cards",
  "facts",
  "table",
  "disclosure",
  "coverage",
]);
const memory = new Map<string, LayoutProfile>();

/** FNV-1a over origin and path: the stored key never reveals the address. */
export function pageKey(url: string | null | undefined) {
  let page: string;
  try {
    const parsed = new URL(url ?? "");
    page = `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
  return hashOf(page);
}
/** The same for a whole site (origin only), for structure shared by compatible pages (P14F). */
export function siteKey(url: string | null | undefined) {
  try {
    return `site:${hashOf(new URL(url ?? "").origin)}`;
  } catch {
    return null;
  }
}
function hashOf(page: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < page.length; i++) {
    hash ^= page.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function valid(value: unknown): value is LayoutProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as LayoutProfile;
  return (
    profile.version === 1 &&
    Array.isArray(profile.blocks) &&
    profile.blocks.length > 0 &&
    profile.blocks.length <= MAX_BLOCKS &&
    profile.blocks.every(
      (b) =>
        b &&
        kinds.has(b.kind) &&
        (b.height === undefined || (Number.isFinite(b.height) && b.height >= 0)) &&
        (b.count === undefined || (Number.isInteger(b.count) && b.count >= 0)),
    )
  );
}
function readAll(): Record<string, LayoutProfile> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => valid(v)));
  } catch {
    return {};
  }
}
/**
 * What the user asked of the page (P14G). Different objectives on one page get different
 * layouts; the same objective, or the same task on a compatible page of the site, stays visually
 * consistent. Only hashes are stored, never the objective.
 */
export interface LayoutFocus {
  objective?: string | null | undefined;
  task?: string | null | undefined;
}
function focusKeys(url: string | null | undefined, focus: LayoutFocus | undefined) {
  if (!focus) return [pageKey(url), siteKey(url)];
  const page = pageKey(url);
  const site = siteKey(url);
  const objective = focus.objective?.replace(/\s+/g, " ").trim().toLowerCase();
  return [
    page && objective ? `${page}:${hashOf(objective)}` : null,
    site && focus.task ? `${site}:${focus.task}` : null,
    // Until the plan names a task, the page's latest structure is a provisional skeleton only;
    // once it does, another objective's layout is never used.
    focus.task ? null : page,
  ];
}
/**
 * The page's own remembered structure for this objective, else the latest structure the site
 * used for the same task, so compatible pages (two articles, two listings) open with a familiar
 * layout. Structure only: no content, evidence or media is ever reused.
 */
export function rememberedProfile(
  url: string | null | undefined,
  focus?: LayoutFocus,
): LayoutProfile | null {
  const all = readAll();
  for (const key of focusKeys(url, focus))
    if (key) {
      const found = memory.get(key) ?? all[key];
      if (found) return found;
    }
  return null;
}
export function rememberProfile(
  url: string | null | undefined,
  profile: LayoutProfile,
  focus?: LayoutFocus,
) {
  // The plain page key always holds the latest structure, for the provisional skeleton.
  const keys = [...new Set([...focusKeys(url, focus), pageKey(url)])].filter(
    (k): k is string => !!k,
  );
  if (!keys.length || !valid(profile)) return;
  for (const key of keys) memory.set(key, profile);
  try {
    const all = readAll();
    for (const key of keys) delete all[key];
    const entries = [...Object.entries(all), ...keys.map((k) => [k, profile] as const)].slice(
      -MAX_PAGES,
    );
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Storage is a convenience only; the in-memory profile still serves this session.
  }
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
/** The structure of a rendered interface: the kind and height of each top-level block. */
export function measureProfile(stack: Element | null): LayoutProfile | null {
  if (!stack) return null;
  const blocks: SkeletonBlock[] = [];
  for (const el of Array.from(stack.children).slice(0, MAX_BLOCKS)) {
    const height = Math.round(clamp(el.getBoundingClientRect().height, 24, 1600));
    const has = (selector: string) => el.matches(selector) || !!el.querySelector(selector);
    const count = (selector: string) => el.querySelectorAll(selector).length || undefined;
    const kind: BlockKind = el.matches(".mu-hero")
      ? el.querySelector(".mu-hero-media")
        ? "hero-media"
        : "hero"
      : has(".mu-process")
        ? "process"
        : has(".mu-explorer")
          ? "explorer"
          : has(".mu-cards, .mu-planner")
            ? "cards"
            : el.matches("details.mu-disclosure")
              ? "disclosure"
              : el.matches(".mu-coverage")
                ? "coverage"
                : has(".mu-mediatext, .mu-figure, .mu-gallery")
                  ? "media"
                  : has(".mu-facts")
                    ? "facts"
                    : has("table")
                      ? "table"
                      : "section";
    const items =
      kind === "process"
        ? count(".mu-rail [role='tab']")
        : kind === "explorer"
          ? count(".mu-explorer-list [role='tab']")
          : kind === "cards"
            ? count(".mu-topic-card, .mu-plan-item")
            : undefined;
    blocks.push({ kind, height, ...(items ? { count: items } : {}) });
  }
  return blocks.length ? { version: 1, blocks } : null;
}

/**
 * Geometry from what is already known about this generation: before the plan, a typical
 * editorial outline; once the plan and pack arrive, its pattern, stages and registered images.
 */
export function semanticProfile(
  pack: ContextPack | undefined,
  intent: MorphEvent["intent"] | undefined,
): LayoutProfile {
  const images = pack ? mediaRegistry(pack.records).length : null;
  const hero: SkeletonBlock = { kind: images === 0 ? "hero" : "hero-media" };
  if (!intent) return { version: 1, blocks: [hero, { kind: "section" }, { kind: "media" }] };
  const blocks: SkeletonBlock[] = [hero];
  const stages = intent.stages?.length ?? 0;
  const pattern = intent.pattern;
  if (stages >= 2 || pattern === "process")
    blocks.push({ kind: "process", count: clamp(stages || 3, 2, 6) });
  if ((intent.media?.length ?? 0) > 1 || (images ?? 0) > 1) blocks.push({ kind: "media" });
  // A planning task leads with its board, shaped like cards (P14G).
  if (intent.task === "plan") blocks.push({ kind: "cards", count: 3 });
  else if (pattern === "collection" || pattern === "comparison" || pattern === "news")
    blocks.push({ kind: "cards", count: 3 });
  else if (pattern === "reference" || pattern === "profile") blocks.push({ kind: "facts" });
  else blocks.push({ kind: "explorer", count: 4 });
  if (intent.coverage?.some((c) => c.status !== "supported")) blocks.push({ kind: "coverage" });
  return { version: 1, blocks };
}
