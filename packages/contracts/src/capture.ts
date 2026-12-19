import { z } from "zod";

/**
 * Raw capture contract: what the fixed, application-owned extractor returns from a website's
 * isolated world (AD-42). Everything here is untrusted website data. Electron main validates it
 * with these schemas before the page graph is built from it.
 */

/** Approved processing budget for one capture, request to validated graph (AD-42). */
export const CAPTURE_BUDGET_MS = 500;

/** Size bounds. The extractor enforces them and reports each limit it reached. */
export const captureLimits = {
  maxBlocks: 3000,
  maxBlockText: 20_000,
  maxTotalText: 1_000_000,
  maxInlineLinks: 200,
  maxLinkText: 2000,
  maxUrl: 2048,
  maxListItems: 1000,
  maxListDepth: 8,
  maxTableRows: 1000,
  maxTableColumns: 64,
  maxCellText: 2000,
  maxRecordGroups: 64,
  maxRecords: 500,
  maxRecordFields: 32,
  maxNavigationLinks: 500,
  maxPayloadChars: 6_000_000,
} as const;

/** In-memory bounds for incremental graph reconciliation and version history (Phase 6). */
export const reconciliationLimits = {
  maxRecordsPerDataset: 1000,
  maxRowsPerTable: 1000,
  maxHistoricalEvidence: 500,
  maxLedgerEntriesPerTab: 2000,
  maxRetainedGraphs: 8,
} as const;

/** Approved bounds for user-initiated incremental infinite-scroll loading (Phase 6). */
export const loadMoreLimits = {
  maxScrollAttempts: 3,
  maxOperationMs: 10_000,
  maxNewRecords: 100,
  captureBudgetMs: CAPTURE_BUDGET_MS,
  maxNoGrowthAttempts: 2,
  settleTimeoutMs: 1500,
  settleQuietMs: 250,
} as const;

/** Bounds for isolated-world DOM mutation observation and coalescing (Phase 6). */
export const observationLimits = {
  debounceMs: 500,
  maxWaitMs: 1500,
  maxDirtyRoots: 16,
  maxTargetedRoots: 4,
  maxObservedShadowRoots: 256,
  maxPendingMutations: 1000,
} as const;

/** Page region a block was rendered in, from landmarks and rendering. */
export const captureRegionSchema = z.enum([
  "main",
  "header",
  "navigation",
  "complementary",
  "footer",
  "dialog",
  "overlay",
  "unknown",
]);
export type CaptureRegion = z.infer<typeof captureRegionSchema>;

/** A limit the extractor or graph builder reached, making coverage partial. */
export const captureLimitSchema = z.enum([
  "time",
  "blocks",
  "text",
  "list-items",
  "table-rows",
  "table-columns",
  "records",
  "record-fields",
  "inline-links",
  "navigation",
  "depth",
  "payload",
  "build-time",
  "retained-records",
  "history-bound",
  "virtualized",
]);
export type CaptureLimit = z.infer<typeof captureLimitSchema>;

const count = z.number().int().nonnegative();
const blockText = z.string().max(captureLimits.maxBlockText);
const anchor = z.string().max(256).nullable();

export const rawLinkSchema = z.object({
  text: z.string().max(captureLimits.maxLinkText),
  href: z.string().max(captureLimits.maxUrl),
});
export type RawLink = z.infer<typeof rawLinkSchema>;
const links = z.array(rawLinkSchema).max(captureLimits.maxInlineLinks);

const rawBase = {
  region: captureRegionSchema,
  anchor,
  /** Explicit non-generated DOM id on the block element itself (not inherited from a heading). */
  ownId: z.string().max(256).nullable().optional(),
  /** Isolated-world opaque token for targeted recapture; never written to the DOM. */
  targetToken: z.string().max(64).nullable().optional(),
};

export const rawHeadingSchema = z.object({
  kind: z.literal("heading"),
  ...rawBase,
  level: z.number().int().min(1).max(6),
  text: blockText,
  links,
});

export const rawParagraphSchema = z.object({
  kind: z.literal("paragraph"),
  ...rawBase,
  text: blockText,
  links,
});

export const rawQuoteSchema = z.object({
  kind: z.literal("quote"),
  ...rawBase,
  text: blockText,
  links,
  cite: z.string().max(captureLimits.maxUrl).nullable(),
});

export const rawListSchema = z.object({
  kind: z.literal("list"),
  ...rawBase,
  style: z.enum(["unordered", "ordered", "definition"]),
  items: z
    .array(
      z.object({
        depth: z.number().int().min(0).max(captureLimits.maxListDepth),
        term: z.string().max(captureLimits.maxCellText).nullable(),
        text: blockText,
        links,
      }),
    )
    .max(captureLimits.maxListItems),
  truncated: count,
});

export const rawTableCellSchema = z.object({
  text: z.string().max(captureLimits.maxCellText),
  links,
  header: z.boolean(),
  scope: z.enum(["col", "row", "colgroup", "rowgroup"]).nullable(),
  colspan: z.number().int().min(1).max(captureLimits.maxTableColumns),
  rowspan: z.number().int().min(1).max(captureLimits.maxTableRows),
});

export const rawTableSchema = z.object({
  kind: z.literal("table"),
  ...rawBase,
  caption: z.string().max(captureLimits.maxCellText).nullable(),
  containerId: z.string().max(256).nullable().optional(),
  rows: z
    .array(
      z.object({
        section: z.enum(["head", "body", "foot"]),
        /** Explicit row identity attribute (`id`, `itemid`, `data-*-id`, `data-*-key`) when present. */
        key: z.string().max(512).nullable().optional(),
        cells: z.array(rawTableCellSchema).max(captureLimits.maxTableColumns),
      }),
    )
    .max(captureLimits.maxTableRows),
  truncatedRows: count,
  truncatedColumns: count,
});

export const rawCodeSchema = z.object({
  kind: z.literal("code"),
  ...rawBase,
  text: blockText,
  language: z.string().max(32).nullable(),
});

export const rawImageSchema = z.object({
  kind: z.literal("image"),
  ...rawBase,
  src: z.string().max(captureLimits.maxUrl).nullable(),
  alt: z.string().max(captureLimits.maxCellText).nullable(),
  caption: z.string().max(captureLimits.maxCellText).nullable(),
  width: count,
  height: count,
  /** Intrinsic pixel size when decoded, else the declared size attributes, else 0 (P14D). */
  naturalWidth: count.optional(),
  naturalHeight: count.optional(),
  /** The page an enclosing link points to, such as a media file description page. */
  href: z.string().max(captureLimits.maxUrl).nullable().optional(),
  /** Attribution or licence text the page shows beside the image, when present. */
  credit: z.string().max(captureLimits.maxCellText).nullable().optional(),
  /** The source came from a declared lazy-loading attribute or an unloaded candidate. */
  lazy: z.boolean().optional(),
});

export const rawRecordFieldSchema = z.object({
  /** Structural path inside the record, used to align fields across records. */
  path: z.string().max(256),
  role: z.enum(["text", "link", "heading", "time", "image"]),
  label: z.string().max(80).nullable(),
  /** Where the label came from: semantic markup the page declares, or a class name. */
  labelSource: z.enum(["itemprop", "aria-label", "class"]).nullable(),
  text: z.string().max(captureLimits.maxCellText),
  href: z.string().max(captureLimits.maxUrl).nullable(),
  datetime: z.string().max(64).nullable(),
});

export const rawVirtualizationSignalsSchema = z.object({
  detected: z.boolean(),
  ariaSetSize: count.nullable(),
  ariaRowCount: count.nullable(),
  positionedItems: z.boolean(),
  hasSpacers: z.boolean(),
  scrollTop: z.number().nonnegative(),
  scrollHeight: z.number().nonnegative(),
  clientHeight: z.number().nonnegative(),
});
export type RawVirtualizationSignals = z.infer<typeof rawVirtualizationSignalsSchema>;

export const rawRecordsSchema = z.object({
  kind: z.literal("records"),
  ...rawBase,
  /** Number of consecutive sibling elements forming one record. */
  period: z.number().int().min(1).max(3),
  signature: z.string().max(512),
  /** Explicit non-generated container id, when present. */
  containerId: z.string().max(256).nullable().optional(),
  /** Stable tag/role/class signature of the container element. */
  containerSignature: z.string().max(512).nullable().optional(),
  virtualization: rawVirtualizationSignalsSchema.optional(),
  records: z
    .array(
      z.object({
        /** Stable identity candidate from the record's own attributes, when present. */
        key: z.string().max(512).nullable(),
        /** Element's DOM id when separate from `key` (helps detect recycled DOM slots). */
        slotKey: z.string().max(256).nullable().optional(),
        /** Logical 1-based position from `aria-posinset`, `aria-rowindex` or `data-index`. */
        posInSet: z.number().int().positive().nullable().optional(),
        /** Rounded vertical offset (`translateY` or `top` px) for virtualized positioned items. */
        virtualOffset: z.number().finite().nullable().optional(),
        fields: z.array(rawRecordFieldSchema).max(captureLimits.maxRecordFields),
      }),
    )
    .max(captureLimits.maxRecords),
  truncated: count,
});

export const rawBlockSchema = z.discriminatedUnion("kind", [
  rawHeadingSchema,
  rawParagraphSchema,
  rawQuoteSchema,
  rawListSchema,
  rawTableSchema,
  rawCodeSchema,
  rawImageSchema,
  rawRecordsSchema,
]);
export type RawBlock = z.infer<typeof rawBlockSchema>;

const metaText = z.string().max(2000).nullable();

/** Facts the extractor observes before reading content; they decide document eligibility. */
export const captureSignalsSchema = z.object({
  visiblePasswordFields: count,
  hiddenPasswordFields: count,
  paymentFields: count,
  oneTimeCodeFields: count,
  signedIn: z.boolean(),
  noAi: z.boolean(),
});
export type CaptureSignals = z.infer<typeof captureSignalsSchema>;

export const rawCaptureSchema = z.object({
  version: z.literal(1),
  url: z.string().max(8192),
  title: z.string().max(2000),
  lang: z.string().max(35).nullable(),
  contentType: z.string().max(128),
  meta: z.object({
    description: metaText,
    siteName: metaText,
    type: metaText,
    author: metaText,
    published: metaText,
    modified: metaText,
    canonical: z.string().max(captureLimits.maxUrl).nullable(),
  }),
  signals: captureSignalsSchema,
  /** True when the extractor withheld all content because a signal made the page ineligible. */
  withheld: z.boolean(),
  blocks: z.array(rawBlockSchema).max(captureLimits.maxBlocks),
  navigation: z.array(rawLinkSchema).max(captureLimits.maxNavigationLinks),
  stats: z.object({
    elements: count,
    hidden: count,
    controls: count,
    editable: count,
    sensitiveFields: count,
    footnoteMarkers: count,
    decorativeImages: count,
  }),
  unsupported: z.object({
    frames: count,
    canvas: count,
    video: count,
    audio: count,
    embeds: count,
    graphics: count,
  }),
  limits: z.array(captureLimitSchema).max(16),
  scroll: z
    .object({
      scrollTop: z.number().nonnegative(),
      scrollHeight: z.number().nonnegative(),
      clientHeight: z.number().nonnegative(),
    })
    .optional(),
  timing: z.object({ extractMs: z.number().nonnegative() }),
});
export type RawCapture = z.infer<typeof rawCaptureSchema>;

export const rawTargetedEntrySchema = z.object({
  token: z.string().max(64),
  connected: z.boolean(),
  /** False when structural changes require falling back to a bounded full recapture. */
  compatible: z.boolean(),
  blocks: z.array(rawBlockSchema).max(64),
});
export type RawTargetedEntry = z.infer<typeof rawTargetedEntrySchema>;

/** Targeted isolated-world recapture of mutated containers, with mandatory eligibility signals. */
export const rawTargetedCaptureSchema = z.object({
  version: z.literal(1),
  mode: z.literal("targeted"),
  url: z.string().max(8192),
  title: z.string().max(2000),
  contentType: z.string().max(128),
  signals: captureSignalsSchema,
  withheld: z.boolean(),
  targets: z.array(rawTargetedEntrySchema).max(observationLimits.maxTargetedRoots),
  fallbackRequired: z.boolean(),
  fallbackReason: z.string().max(128).nullable(),
  limits: z.array(captureLimitSchema).max(16),
  scroll: z
    .object({
      scrollTop: z.number().nonnegative(),
      scrollHeight: z.number().nonnegative(),
      clientHeight: z.number().nonnegative(),
    })
    .optional(),
  timing: z.object({ extractMs: z.number().nonnegative() }),
});
export type RawTargetedCapture = z.infer<typeof rawTargetedCaptureSchema>;

/** Coalesced mutation batch reported by the isolated-world MutationObserver. */
export const rawMutationBatchSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("batch"),
    token: z.string().max(64),
    seq: count,
    rawMutations: count,
    meaningfulMutations: count,
    ignoredMutations: count,
    categories: z.object({
      added: count,
      removed: count,
      text: count,
      attributes: count,
      shadow: count,
      lazy: count,
    }),
    targetTokens: z.array(z.string().max(64)).max(observationLimits.maxTargetedRoots),
    targetedEligible: z.boolean(),
    fallbackReason: z.string().max(128).nullable(),
    coalescedMs: z.number().nonnegative(),
    observedShadowRoots: count,
  }),
  z.object({
    kind: z.literal("stopped"),
    token: z.string().max(64),
  }),
]);
export type RawMutationBatch = z.infer<typeof rawMutationBatchSchema>;

/** Result of one bounded isolated-world scroll step on the document or a nested container. */
export const rawScrollStepResultSchema = z.object({
  target: z.enum(["document", "nested-container", "none"]),
  virtualized: z.boolean(),
  moved: z.boolean(),
  beforeScrollTop: z.number().nonnegative(),
  afterScrollTop: z.number().nonnegative(),
  beforeScrollHeight: z.number().nonnegative(),
  afterScrollHeight: z.number().nonnegative(),
  clientHeight: z.number().nonnegative(),
  atBottom: z.boolean(),
  endOfContent: z.boolean(),
  endOfContentSignal: z.string().max(160).nullable(),
  busy: z.boolean(),
  domGrew: z.boolean(),
  settleMs: z.number().nonnegative(),
});
export type RawScrollStepResult = z.infer<typeof rawScrollStepResultSchema>;
