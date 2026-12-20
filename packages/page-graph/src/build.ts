import {
  type CaptureLimit,
  type CaptureRegion,
  type CaptureSource,
  type Coverage,
  captureLimits,
  type GraphBlock,
  type GraphLink,
  type GraphSection,
  type IdentityConfidence,
  type IdentityStrategy,
  type LogicalId,
  type PageGraph,
  type PageType,
  type RawBlock,
  type RawCapture,
  type RawLink,
  type RawVirtualizationSignals,
} from "@morph/contracts";
import { shapeDataset } from "./records.js";
import { shapeTable } from "./tables.js";
import {
  countWords,
  hash64,
  isInstructionLike,
  normalizeText,
  redactSecrets,
  slug,
  type TextMode,
  truncate,
} from "./text.js";
import { canonicalIdentity, declaredCanonical, parseUrl, verifyLink } from "./url.js";

/** A page graph before capture timings are known. */
export type PageGraphBody = Omit<PageGraph, "timings">;

export interface BuildOptions {
  captureId: string;
  source: Pick<
    CaptureSource,
    "tabId" | "pageInstanceId" | "navigationEpoch" | "captureRevision" | "capturedAt" | "httpStatus"
  >;
  /** Deadline on `now()`. Blocks after it are left out and coverage is marked partial. */
  deadline?: number;
  now?: () => number;
}

/** Per-record capture metadata kept out of the public graph contract, used for reconciliation. */
export interface RecordCaptureMeta {
  slotKey: string | null;
  posInSet: number | null;
  virtualOffset: number | null;
}

/** Per-block capture metadata kept in memory for incremental reconciliation and targeted capture. */
export interface BlockCaptureMeta {
  ownId: string | null;
  targetToken: string | null;
  scope: string;
  containerId: string | null;
  containerSignature: string | null;
  signature: string | null;
  virtualization: RawVirtualizationSignals | null;
  keyCollisions: number;
  records: RecordCaptureMeta[];
}

export interface BuildMetadata {
  /** Indexed by `block.id` (`EvidenceId`) from the fresh build. */
  blocks: Map<string, BlockCaptureMeta>;
  scroll: { scrollTop: number; scrollHeight: number; clientHeight: number } | null;
}

export interface BuiltPageGraph {
  graph: PageGraphBody;
  meta: BuildMetadata;
}

type Common = Pick<
  GraphBlock,
  | "id"
  | "logicalId"
  | "evidenceVersion"
  | "previousEvidenceId"
  | "firstSeenRevision"
  | "lastSeenRevision"
  | "presence"
  | "identityStrategy"
  | "identityConfidence"
  | "order"
  | "region"
  | "sectionId"
  | "address"
  | "contentHash"
  | "anchor"
  | "duplicateOf"
  | "instructionLike"
  | "redactedSecrets"
>;
/** Kind-specific part of a block, keyed by its kind. */
type Body<K extends GraphBlock["kind"]> = Omit<Extract<GraphBlock, { kind: K }>, keyof Common>;
type AnyBody = { [K in GraphBlock["kind"]]: Body<K> }[GraphBlock["kind"]];

const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, "");
const linkLetters = (links: GraphLink[]) => links.reduce((n, l) => n + letters(l.text).length, 0);

/**
 * Builds the Semantic Page Graph from a validated raw capture: normalizes and redacts text,
 * verifies links, groups blocks into heading sections per region, types table and record values,
 * and assigns deterministic semantic addresses, logical ids and versioned evidence ids.
 */
export function buildPageGraph(raw: RawCapture, options: BuildOptions): PageGraphBody {
  return buildPageGraphWithMeta(raw, options).graph;
}

/** Builds the Semantic Page Graph along with ephemeral capture metadata used for reconciliation. */
export function buildPageGraphWithMeta(raw: RawCapture, options: BuildOptions): BuiltPageGraph {
  const page = parseUrl(raw.url);
  if (!page) throw new Error("The capture URL is not a valid URL");
  const now = options.now ?? (() => performance.now());
  const rev = options.source.captureRevision;
  const lang = raw.lang ? normalizeText(raw.lang).slice(0, 35) || null : null;
  const canonicalUrl = canonicalIdentity(declaredCanonical(raw.meta.canonical, page) ?? page.href);
  const pageKey = `${options.source.pageInstanceId}|${canonicalUrl}`;

  const { elements: _elements, ...extractorExclusions } = raw.stats;
  const excluded: Coverage["excluded"] = {
    ...extractorExclusions,
    unsafeLinks: 0,
    redactedSecrets: 0,
    affordances: 0,
    linkClusters: 0,
  };
  const reasons = new Set<CaptureLimit>(raw.limits);

  let redacted = 0;
  const clean = (
    text: string,
    mode: TextMode = "flow",
    max: number = captureLimits.maxBlockText,
  ) => {
    const result = redactSecrets(normalizeText(text, mode));
    redacted += result.count;
    return truncate(result.text, max);
  };
  const cleanLinks = (links: RawLink[]): GraphLink[] => {
    const out: GraphLink[] = [];
    const seen = new Set<string>();
    for (const link of links) {
      const verified = verifyLink(
        link.href,
        clean(link.text, "flow", captureLimits.maxLinkText),
        page,
      );
      if (!verified) {
        excluded.unsafeLinks += 1;
        continue;
      }
      const key = `${verified.url}\n${verified.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(verified);
    }
    return out;
  };

  const ids = new Set<string>();
  const uniqueId = (prefix: "ev" | "lg" | "sec", seed: string) => {
    let id = `${prefix}_${hash64(`${pageKey}\n${seed}`)}`;
    for (let n = 1; ids.has(id); n++) id = `${prefix}_${hash64(`${pageKey}\n${seed}\n${n}`)}`;
    ids.add(id);
    return id;
  };

  const stacks = new Map<CaptureRegion, { id: string; level: number; slug: string }[]>();
  const stackOf = (region: CaptureRegion) => {
    const existing = stacks.get(region);
    if (existing) return existing;
    const stack: { id: string; level: number; slug: string }[] = [];
    stacks.set(region, stack);
    return stack;
  };
  const ordinals = new Map<string, number>();
  const next = (key: string) => {
    const n = (ordinals.get(key) ?? 0) + 1;
    ordinals.set(key, n);
    return n;
  };
  const scopeOf = (region: CaptureRegion, kind: string) =>
    `${[region, ...stackOf(region).map((s) => s.slug)].join("/")}/${kind}`;
  const place = (region: CaptureRegion, kind: string) => {
    const scope = scopeOf(region, kind);
    return {
      // Readable position, for locating and for recognizing edits between captures.
      address: `${scope}[${next(`address|${scope}`)}]`,
      scope,
      sectionId: stackOf(region).at(-1)?.id ?? null,
    };
  };
  /**
   * Evidence identity is content-addressed within its scope (region, section path and kind),
   * never positional: inserting, removing or editing other units leaves an unchanged unit's id
   * as it was. Identical content in different scopes, or repeated within one, stays distinct by
   * its scope and occurrence; it is linked by `duplicateOf`, never merged.
   */
  const identify = (scope: string, contentHash: string) => {
    const seed = `${scope}\n${contentHash}`;
    return uniqueId("ev", `${seed}\n${next(`identity|${seed}`)}`);
  };
  /** Stable logical identity for a block/row/record, separate from its versioned evidence id. */
  const logicalIdentify = (seed: string): LogicalId =>
    uniqueId("lg", `${seed}\n${next(`logical|${seed}`)}`) as LogicalId;
  /** A container's slot: what stays the same while its rows or records change. */
  const slotOf = (scope: string, signature: unknown) => {
    const seed = `${scope}\n${hash64(JSON.stringify(signature))}`;
    return `${seed}#${next(`slot|${seed}`)}`;
  };

  const blocks: GraphBlock[] = [];
  const sections: GraphSection[] = [];
  const navigation: GraphLink[] = cleanLinks(raw.navigation);
  const blockMeta = new Map<string, BlockCaptureMeta>();
  const firstByContent = new Map<string, string>();
  const lastKind = new Map<CaptureRegion, GraphBlock["kind"]>();
  let instructionLike = 0;

  const emit = (
    rawBlock: RawBlock,
    body: AnyBody,
    content: unknown,
    quote: string,
    text: string,
    extra: {
      logicalSeed?: string;
      identityStrategy?: IdentityStrategy;
      identityConfidence?: IdentityConfidence;
      containerId?: string | null;
      containerSignature?: string | null;
      signature?: string | null;
      virtualization?: RawVirtualizationSignals | null;
      keyCollisions?: number;
      records?: RecordCaptureMeta[];
    } = {},
  ) => {
    const { address, scope, sectionId } = place(rawBlock.region, body.kind);
    const contentHash = hash64(`${body.kind}\n${JSON.stringify(content)}`);
    const id = identify(scope, contentHash);
    const ownId = rawBlock.ownId ? truncate(normalizeText(rawBlock.ownId), 256) || null : null;
    const identityStrategy: IdentityStrategy =
      extra.identityStrategy ?? (ownId ? "anchor" : "content-scoped");
    const identityConfidence: IdentityConfidence =
      extra.identityConfidence ?? (ownId ? "strong" : "structural");
    const logicalSeed =
      extra.logicalSeed ??
      (ownId ? `block-own|${body.kind}|${ownId}` : `block|${scope}|${contentHash}`);
    const logicalId = logicalIdentify(logicalSeed);
    const duplicateKey = `${body.kind}:${contentHash}`;
    const duplicateOf = firstByContent.get(duplicateKey) ?? null;
    if (!duplicateOf) firstByContent.set(duplicateKey, id);
    const flagged = isInstructionLike(text);
    if (flagged) instructionLike += 1;
    const block = {
      ...body,
      id,
      logicalId,
      evidenceVersion: 1,
      previousEvidenceId: null,
      firstSeenRevision: rev,
      lastSeenRevision: rev,
      presence: "present",
      identityStrategy,
      identityConfidence,
      order: blocks.length,
      region: rawBlock.region,
      sectionId,
      address,
      contentHash,
      anchor: {
        fragment: rawBlock.anchor ? truncate(normalizeText(rawBlock.anchor), 256) || null : null,
        quote: truncate(quote, 160),
      },
      duplicateOf,
      instructionLike: flagged,
      redactedSecrets: redacted,
    } as GraphBlock;
    blocks.push(block);
    blockMeta.set(id, {
      ownId,
      targetToken: rawBlock.targetToken ?? null,
      scope,
      containerId: extra.containerId ?? ownId,
      containerSignature: extra.containerSignature ?? null,
      signature: extra.signature ?? null,
      virtualization: extra.virtualization ?? null,
      keyCollisions: extra.keyCollisions ?? 0,
      records: extra.records ?? [],
    });
    lastKind.set(rawBlock.region, block.kind);
    return block;
  };

  for (let i = 0; i < raw.blocks.length; i++) {
    if (options.deadline !== undefined && i % 32 === 0 && now() > options.deadline) {
      reasons.add("build-time");
      break;
    }
    const rawBlock = raw.blocks[i];
    if (!rawBlock) continue;
    redacted = 0;
    switch (rawBlock.kind) {
      case "heading": {
        const text = clean(rawBlock.text);
        if (!text) break;
        const links = cleanLinks(rawBlock.links).filter(
          (link) => !(link.relation === "same-document" && letters(link.text).length <= 2),
        );
        const stack = stackOf(rawBlock.region);
        while ((stack.at(-1)?.level ?? 0) >= rawBlock.level) stack.pop();
        const parent = stack.at(-1) ?? null;
        const heading = emit(
          rawBlock,
          { kind: "heading", level: rawBlock.level, text, links },
          [text, rawBlock.level],
          text,
          text,
        );
        const titleSlug = slug(text);
        const pathKey = `${rawBlock.region}/${[...stack.map((s) => s.slug), titleSlug].join("/")}`;
        const ordinal = next(`section|${pathKey}`);
        const id = uniqueId("sec", `${pathKey}#${ordinal}`);
        sections.push({
          id,
          parentId: parent?.id ?? null,
          headingId: heading.id,
          level: rawBlock.level,
          title: text,
          region: rawBlock.region,
          order: sections.length,
        });
        stack.push({
          id,
          level: rawBlock.level,
          slug: ordinal > 1 ? `${titleSlug}-${ordinal}` : titleSlug,
        });
        break;
      }
      case "paragraph": {
        const text = clean(rawBlock.text);
        if (!text) break;
        const links = cleanLinks(rawBlock.links);
        const textLetters = letters(text).length;
        if (
          links.length >= 3 &&
          linkLetters(links) >= textLetters * 0.8 &&
          links.every((link) => countWords(link.text) <= 3)
        ) {
          // A cluster of short links (menus, breadcrumbs, tag lists) is navigation, not prose.
          // Links that read as phrases (titles, messages) keep the paragraph as content.
          excluded.linkClusters += 1;
          navigation.push(...links);
          break;
        }
        if (
          lastKind.get(rawBlock.region) === "heading" &&
          links.length > 0 &&
          textLetters <= 24 &&
          linkLetters(links) >= textLetters
        ) {
          // A short link-only control next to a heading ("[edit]", "permalink").
          excluded.affordances += 1;
          break;
        }
        emit(
          rawBlock,
          { kind: "paragraph", text, links },
          [text, links.map((l) => l.url)],
          text,
          text,
        );
        break;
      }
      case "quote": {
        const text = clean(rawBlock.text);
        if (!text) break;
        const links = cleanLinks(rawBlock.links);
        const cite = rawBlock.cite ? (verifyLink(rawBlock.cite, "", page)?.url ?? null) : null;
        emit(rawBlock, { kind: "quote", text, links, cite }, [text, cite], text, text);
        break;
      }
      case "list": {
        const items = rawBlock.items
          .map((item) => ({
            depth: item.depth,
            term:
              item.term !== null
                ? clean(item.term, "flow", captureLimits.maxCellText) || null
                : null,
            text: clean(item.text),
            links: cleanLinks(item.links),
          }))
          .filter((item) => item.text || item.term);
        if (items.length === 0) break;
        const text = items
          .map((item) => (item.term ? `${item.term}: ${item.text}` : item.text))
          .join("\n");
        emit(
          rawBlock,
          { kind: "list", style: rawBlock.style, items, truncated: rawBlock.truncated },
          items.map((item) => [item.depth, item.term, item.text]),
          text,
          text,
        );
        break;
      }
      case "table": {
        const shaped = shapeTable(
          rawBlock,
          { text: (t) => clean(t, "flow", captureLimits.maxCellText), links: cleanLinks },
          lang,
        );
        if (shaped.rows.every((row) => row.cells.every((cell) => !cell.text))) break;
        const rowHashes = shaped.rows.map((row) =>
          hash64(JSON.stringify(row.cells.map((c) => [c.column, c.text]))),
        );
        const text = shaped.rows.map((row) => row.cells.map((c) => c.text).join(" | ")).join("\n");
        const containerId = rawBlock.containerId ?? rawBlock.ownId ?? null;
        // Rows belong to the table's slot (caption and column labels), so adding, removing or
        // editing one row keeps the other rows' ids.
        const slot = slotOf(scopeOf(rawBlock.region, "table"), [
          shaped.caption,
          shaped.columns.map((column) => column.label),
        ]);
        const block = emit(
          rawBlock,
          {
            kind: "table",
            caption: shaped.caption,
            columns: shaped.columns,
            rows: [],
            truncated: {
              rows: rawBlock.truncatedRows,
              columns: rawBlock.truncatedColumns + shaped.droppedColumns,
            },
          },
          [shaped.caption, rowHashes],
          shaped.caption ?? text,
          text,
          {
            logicalSeed: containerId ? `table-id|${containerId}` : `table-slot|${slot}`,
            identityStrategy: containerId ? "attribute" : "structural",
            identityConfidence: containerId ? "strong" : "structural",
            containerId,
          },
        );
        if (block.kind === "table") {
          const rowKeyCounts = new Map<string, number>();
          const rowLabelCounts = new Map<string, number>();
          for (const row of shaped.rows) {
            if (row.rowKey) rowKeyCounts.set(row.rowKey, (rowKeyCounts.get(row.rowKey) ?? 0) + 1);
            if (!row.header && row.label)
              rowLabelCounts.set(row.label, (rowLabelCounts.get(row.label) ?? 0) + 1);
          }
          block.rows = shaped.rows.map((row, r) => {
            const contentHash = rowHashes[r] ?? hash64("");
            const uniqueKey = row.rowKey && rowKeyCounts.get(row.rowKey) === 1 ? row.rowKey : null;
            const uniqueLabel =
              !row.header && row.label && rowLabelCounts.get(row.label) === 1 ? row.label : null;
            const strategy: IdentityStrategy = uniqueKey
              ? "attribute"
              : uniqueLabel
                ? "structural"
                : "content-scoped";
            const confidence: IdentityConfidence =
              uniqueKey || uniqueLabel
                ? "strong"
                : row.rowKey && (rowKeyCounts.get(row.rowKey) ?? 0) > 1
                  ? "ambiguous"
                  : "structural";
            const logicalSeed = uniqueKey
              ? `${block.logicalId}/row-attr|${uniqueKey}`
              : uniqueLabel
                ? `${block.logicalId}/row-label|${uniqueLabel}`
                : `${block.logicalId}/row-content|${contentHash}`;
            return {
              id: identify(`${slot}/row`, contentHash),
              logicalId: logicalIdentify(logicalSeed),
              evidenceVersion: 1,
              previousEvidenceId: null,
              firstSeenRevision: rev,
              lastSeenRevision: rev,
              presence: "present",
              identityStrategy: strategy,
              identityConfidence: confidence,
              header: row.header,
              rowKey: row.rowKey,
              label: row.label,
              contentHash,
              cells: row.cells,
            };
          });
        }
        break;
      }
      case "code": {
        const text = clean(rawBlock.text, "preformatted");
        if (!text) break;
        const language =
          rawBlock.language && /^[a-z0-9+#.-]{1,32}$/i.test(rawBlock.language)
            ? rawBlock.language.toLowerCase()
            : null;
        emit(
          rawBlock,
          { kind: "code", text, language, lines: text.split("\n").length },
          [language, text],
          text.split("\n")[0] ?? "",
          text,
        );
        break;
      }
      case "image": {
        const alt =
          rawBlock.alt !== null
            ? clean(rawBlock.alt, "flow", captureLimits.maxCellText) || null
            : null;
        const caption =
          rawBlock.caption !== null
            ? clean(rawBlock.caption, "flow", captureLimits.maxCellText) || null
            : null;
        let src: string | null = null;
        if (rawBlock.src) {
          src = verifyLink(rawBlock.src, "", page)?.url ?? null;
          if (!src) excluded.unsafeLinks += 1;
        }
        if (!src && !alt && !caption) break;
        const href = rawBlock.href ? (verifyLink(rawBlock.href, "", page)?.url ?? null) : null;
        const credit =
          rawBlock.credit != null
            ? clean(rawBlock.credit, "flow", captureLimits.maxCellText) || null
            : null;
        emit(
          rawBlock,
          {
            kind: "image",
            src,
            alt,
            caption,
            width: rawBlock.width,
            height: rawBlock.height,
            naturalWidth: rawBlock.naturalWidth ?? 0,
            naturalHeight: rawBlock.naturalHeight ?? 0,
            href,
            credit,
          },
          [src, alt, caption],
          caption ?? alt ?? "",
          `${alt ?? ""} ${caption ?? ""}`,
        );
        break;
      }
      case "records": {
        const shaped = shapeDataset(
          rawBlock,
          {
            text: (t) => clean(t, "flow", captureLimits.maxCellText),
            link: (href, text) => {
              const link = verifyLink(href, text, page);
              if (!link) excluded.unsafeLinks += 1;
              return link;
            },
          },
          lang,
        );
        if (shaped.records.length === 0) break;
        const text = shaped.records
          .map((record) => record.values.map((v) => v?.text ?? "").join(" "))
          .join("\n");
        const containerId = rawBlock.containerId ?? rawBlock.ownId ?? null;
        const virt = rawBlock.virtualization ?? null;
        const declaredTotalRecords = virt?.ariaSetSize ?? virt?.ariaRowCount ?? null;
        const virtualized = Boolean(virt?.detected);
        if (
          virtualized &&
          ((declaredTotalRecords !== null && shaped.records.length < declaredTotalRecords) ||
            (virt !== null && virt.scrollHeight > virt.clientHeight + 24))
        ) {
          reasons.add("virtualized");
        }
        // Records belong to the dataset's slot (its field structure) and keep their ids while
        // other records are added, removed or edited.
        const slot = slotOf(
          scopeOf(rawBlock.region, "dataset"),
          shaped.fields.map((field) => field.key),
        );
        const block = emit(
          rawBlock,
          {
            kind: "dataset",
            fields: shaped.fields,
            records: [],
            virtualized,
            collectionAmbiguous: false,
            evictedPreviouslyObserved: 0,
            declaredTotalRecords,
            truncated: rawBlock.truncated,
          },
          [shaped.fields.map((f) => f.key), shaped.records.map((r) => r.contentHash)],
          shaped.records[0]?.title ?? "",
          text,
          {
            logicalSeed: containerId ? `dataset-id|${containerId}` : `dataset-slot|${slot}`,
            identityStrategy: containerId ? "attribute" : "structural",
            identityConfidence: containerId ? "strong" : "structural",
            containerId,
            containerSignature: rawBlock.containerSignature ?? null,
            signature: rawBlock.signature,
            virtualization: virt,
            keyCollisions: shaped.keyCollisions,
            records: shaped.records.map((record) => ({
              slotKey: record.slotKey,
              posInSet: record.posInSet,
              virtualOffset: record.virtualOffset,
            })),
          },
        );
        if (block.kind === "dataset") {
          const firstRecord = new Map<string, string>();
          block.records = shaped.records.map((record) => {
            const id = identify(`${slot}/record\n${record.key}`, record.contentHash);
            const logicalSeed =
              record.keySource === "attribute" ||
              record.keySource === "link" ||
              record.keySource === "pos-in-set"
                ? `${block.logicalId}/rec-${record.keySource}|${record.key}`
                : `${block.logicalId}/rec-content|${record.key}`;
            const logicalId = logicalIdentify(logicalSeed);
            const duplicateOf = firstRecord.get(record.contentHash) ?? null;
            if (!duplicateOf) firstRecord.set(record.contentHash, id);
            return {
              id,
              logicalId,
              evidenceVersion: 1,
              previousEvidenceId: null,
              firstSeenRevision: rev,
              lastSeenRevision: rev,
              presence: "present",
              identityStrategy: record.identityStrategy,
              identityConfidence: record.identityConfidence,
              key: record.key,
              keySource: record.keySource,
              posInSet: record.posInSet,
              contentHash: record.contentHash,
              duplicateOf,
              title: record.title,
              url: record.url,
              values: record.values,
            };
          });
        }
        break;
      }
    }
    excluded.redactedSecrets += redacted;
  }

  const counts = countBlocks(blocks, navigation.length, sections.length);
  const status = reasons.size > 0 ? "partial" : "complete";
  const metaText = (value: string | null) => (value ? clean(value, "flow", 2000) || null : null);
  return {
    graph: {
      schemaVersion: 1,
      captureId: options.captureId,
      trust: "untrusted-web-content",
      source: {
        ...options.source,
        url: raw.url,
        canonicalUrl,
        title: clean(raw.title, "flow", 2000),
        lang,
        siteName: metaText(raw.meta.siteName),
      },
      pageType: classifyPage(blocks),
      meta: {
        description: metaText(raw.meta.description),
        type: metaText(raw.meta.type),
        author: metaText(raw.meta.author),
        published: metaText(raw.meta.published),
        modified: metaText(raw.meta.modified),
      },
      sections,
      blocks,
      navigation: dedupeLinks(navigation).slice(0, captureLimits.maxNavigationLinks),
      historicalEvidence: [],
      truncatedHistory: 0,
      coverage: {
        status,
        reasons: [...reasons],
        counts,
        excluded,
        unsupported: raw.unsupported,
        instructionLike,
      },
    },
    meta: {
      blocks: blockMeta,
      scroll: raw.scroll ?? null,
    },
  };
}

function dedupeLinks(links: GraphLink[]): GraphLink[] {
  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  });
}

/** Words a block contributes, for coverage and page-type classification. */
export function blockWords(block: GraphBlock): number {
  switch (block.kind) {
    case "heading":
    case "paragraph":
    case "quote":
    case "code":
      return countWords(block.text);
    case "list":
      return block.items.reduce((n, item) => n + countWords(`${item.term ?? ""} ${item.text}`), 0);
    case "table":
      return block.rows.reduce(
        (n, row) => n + row.cells.reduce((m, c) => m + countWords(c.text), 0),
        0,
      );
    case "dataset":
      return block.records.reduce(
        (n, record) => n + record.values.reduce((m, v) => m + (v ? countWords(v.text) : 0), 0),
        0,
      );
    case "image":
      return countWords(`${block.alt ?? ""} ${block.caption ?? ""}`);
  }
}

export function countBlocks(
  blocks: GraphBlock[],
  navigationLinks: number,
  sections: number,
): Coverage["counts"] {
  const counts: Coverage["counts"] = {
    blocks: blocks.length,
    headings: 0,
    paragraphs: 0,
    quotes: 0,
    lists: 0,
    listItems: 0,
    tables: 0,
    tableRows: 0,
    code: 0,
    images: 0,
    datasets: 0,
    records: 0,
    previouslyObservedRecords: 0,
    links: 0,
    navigationLinks,
    sections,
    words: 0,
  };
  for (const block of blocks) {
    counts.words += blockWords(block);
    switch (block.kind) {
      case "heading":
        counts.headings += 1;
        counts.links += block.links.length;
        break;
      case "paragraph":
        counts.paragraphs += 1;
        counts.links += block.links.length;
        break;
      case "quote":
        counts.quotes += 1;
        counts.links += block.links.length;
        break;
      case "list":
        counts.lists += 1;
        counts.listItems += block.items.length;
        counts.links += block.items.reduce((n, item) => n + item.links.length, 0);
        break;
      case "table":
        counts.tables += 1;
        counts.tableRows += block.rows.length;
        counts.links += block.rows.reduce(
          (n, row) => n + row.cells.reduce((m, c) => m + c.links.length, 0),
          0,
        );
        break;
      case "code":
        counts.code += 1;
        break;
      case "image":
        counts.images += 1;
        break;
      case "dataset":
        counts.datasets += 1;
        counts.records += block.records.length;
        counts.previouslyObservedRecords += block.records.filter(
          (record) => record.presence === "previously-observed",
        ).length;
        counts.links += block.records.reduce(
          (n, record) => n + record.values.filter((v) => v?.url).length,
          0,
        );
        break;
    }
  }
  return counts;
}

/**
 * Records in datasets where most records have their own image and at least two other fields,
 * counting only collections that come before most of the page's paragraphs.
 */
function imageCollection(blocks: GraphBlock[]) {
  let count = 0;
  const paragraphs = blocks.flatMap((b, i) => (b.kind === "paragraph" ? [i] : []));
  for (const [index, block] of blocks.entries()) {
    if (paragraphs.filter((i) => i < index).length > paragraphs.length / 2) continue;
    if (block.kind !== "dataset" || block.records.length < 6) continue;
    const images = block.fields.flatMap((f, i) => (f.role === "image" ? [i] : []));
    const attributes = block.fields.filter((f) => f.role !== "image").length;
    if (!images.length || attributes < 2) continue;
    const pictured = block.records.filter((r) => images.some((i) => r.values[i])).length;
    if (pictured >= block.records.length * 0.6) count += block.records.length;
  }
  return count;
}
/**
 * Page type from the composition of the primary content: the main landmark when the page has
 * one, otherwise everything outside page chrome.
 */
export function classifyPage(blocks: GraphBlock[]): PageType {
  const hasMain = blocks.some((block) => block.region === "main");
  const primary = blocks.filter((block) =>
    hasMain ? block.region === "main" : block.region === "unknown",
  );
  let total = 0;
  let prose = 0;
  let records = 0;
  let recordWords = 0;
  let tableWords = 0;
  let codeWords = 0;
  let paragraphs = 0;
  for (const block of primary) {
    const words = blockWords(block);
    total += words;
    if (block.kind === "paragraph" || block.kind === "quote") {
      prose += words;
      paragraphs += 1;
    } else if (block.kind === "list") prose += words * 0.5;
    else if (block.kind === "dataset") {
      recordWords += words;
      records += block.records.length;
    } else if (block.kind === "table") tableWords += words;
    else if (block.kind === "code") codeWords += words;
  }
  if (total < 20 && records === 0) return "empty";
  if (records >= 5 && recordWords >= total * 0.4 && recordWords >= prose) return "listing";
  // Structure, not word share (P14F corrections): a repeated collection whose records each carry
  // their own image and several attributes, placed before most of the prose (a product or poster
  // grid, not a trailing related-stories carousel), is browsed even when prose outweighs it.
  if (imageCollection(primary) >= 6 && recordWords >= total * 0.05) return "listing";
  if (codeWords >= total * 0.3) return "code";
  if (tableWords >= total * 0.5) return "data";
  if (prose >= total * 0.5 && paragraphs >= 3) return "article";
  return "mixed";
}
