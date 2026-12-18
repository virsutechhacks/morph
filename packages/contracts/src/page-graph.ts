import { z } from "zod";
import { tabIdSchema } from "./browser.js";
import { captureLimitSchema, captureLimits, captureRegionSchema } from "./capture.js";

/**
 * Semantic Page Graph contract (SYSTEM.md "Semantic Page Graph algorithm", BOUNDARIES.md
 * "Content block & dataset" and "Source reference"). All text is untrusted website data: it is
 * never interpreted as instructions, markup or code.
 *
 * Provenance: text, links, image references, captions, table headers and page metadata are what
 * the page provides, normalized but never invented. MORPH's own inferences are kept apart and
 * named as such: the page type, value typing (beside the displayed text), column and field types,
 * generated field labels (`labelSource`), duplicate links and instruction-like flags. Missing
 * information stays missing (null), never filled in.
 */

/** Evidence unit (block, table row or record) of one page instance. Stable while content is. */
export const evidenceIdSchema = z.string().regex(/^ev_[0-9a-f]{16}$/);
export type EvidenceId = z.infer<typeof evidenceIdSchema>;
export const sectionIdSchema = z.string().regex(/^sec_[0-9a-f]{16}$/);
export type SectionId = z.infer<typeof sectionIdSchema>;
/** One capture batch. */
export const captureIdSchema = z.string().regex(/^cap_[0-9a-f]{32}$/);
export type CaptureId = z.infer<typeof captureIdSchema>;
export const contentHashSchema = z.string().regex(/^[0-9a-f]{16}$/);

const count = z.number().int().nonnegative();
/** An http(s) URL whose authority has no user information (`user:password@`). */
const withoutCredentials = (value: string) => /^https?:\/\/[^/?#@\\]+(?:[/?#]|$)/i.test(value);
const blockText = z.string().max(captureLimits.maxBlockText);
const cellText = z.string().max(captureLimits.maxCellText);
const webUrl = z
  .string()
  .max(captureLimits.maxUrl)
  .regex(/^https?:\/\//);

/** A verified http(s) link target. Unsafe or credential-bearing targets are never included. */
export const graphLinkSchema = z.object({
  text: z.string().max(captureLimits.maxLinkText),
  url: webUrl,
  relation: z.enum(["same-document", "same-site", "external"]),
});
export type GraphLink = z.infer<typeof graphLinkSchema>;
const links = z.array(graphLinkSchema).max(captureLimits.maxInlineLinks);

export const valueTypeSchema = z.enum([
  "text",
  "number",
  "currency",
  "percent",
  "quantity",
  "date",
  "boolean",
]);
export type ValueType = z.infer<typeof valueTypeSchema>;

/**
 * MORPH's deterministic typing of a displayed value: an inference, so the page's displayed text
 * is always kept beside it.
 */
export const typedValueSchema = z.object({
  type: valueTypeSchema,
  number: z.number().finite().nullable(),
  /** Upper bound when the text states a range. */
  numberMax: z.number().finite().nullable(),
  unit: z.string().max(32).nullable(),
  /** ISO 4217 code when known, otherwise the displayed symbol. */
  currency: z.string().max(8).nullable(),
  /** ISO 8601 date or date-time. */
  date: z.string().max(64).nullable(),
  flag: z.boolean().nullable(),
  qualifier: z
    .enum([
      "approximate",
      "at-least",
      "at-most",
      "from",
      "up-to",
      "range",
      "less-than",
      "more-than",
    ])
    .nullable(),
});
export type TypedValue = z.infer<typeof typedValueSchema>;

/** Where the evidence came from on the page. */
export const sourceAnchorSchema = z.object({
  /** Nearest element id usable as a URL fragment, if the page provides one. */
  fragment: z.string().max(256).nullable(),
  /** Leading excerpt for locating the text in the source page. */
  quote: z.string().max(160),
});

const blockBase = {
  id: evidenceIdSchema,
  /** Document order across all blocks. */
  order: count,
  region: captureRegionSchema,
  sectionId: sectionIdSchema.nullable(),
  /** Deterministic semantic address: region, section path, kind and ordinal or record key. */
  address: z.string().max(1024),
  contentHash: contentHashSchema,
  anchor: sourceAnchorSchema,
  /** Inferred: an earlier block with identical kind and content (repeated boilerplate). */
  duplicateOf: evidenceIdSchema.nullable(),
  /** Text that reads like instructions to an AI. Kept as data and flagged, never followed. */
  instructionLike: z.boolean(),
  redactedSecrets: count,
};

export const headingBlockSchema = z.object({
  kind: z.literal("heading"),
  ...blockBase,
  level: z.number().int().min(1).max(6),
  text: blockText,
  links,
});

export const paragraphBlockSchema = z.object({
  kind: z.literal("paragraph"),
  ...blockBase,
  text: blockText,
  links,
});

export const quoteBlockSchema = z.object({
  kind: z.literal("quote"),
  ...blockBase,
  text: blockText,
  links,
  cite: webUrl.nullable(),
});

export const listBlockSchema = z.object({
  kind: z.literal("list"),
  ...blockBase,
  style: z.enum(["unordered", "ordered", "definition"]),
  items: z
    .array(
      z.object({
        depth: z.number().int().min(0).max(captureLimits.maxListDepth),
        term: cellText.nullable(),
        text: blockText,
        links,
      }),
    )
    .max(captureLimits.maxListItems),
  truncated: count,
});

export const tableCellSchema = z.object({
  text: cellText,
  value: typedValueSchema,
  links,
  header: z.boolean(),
  /** First grid column this cell occupies, after expanding row and column spans. */
  column: count,
  colspan: z.number().int().min(1),
  rowspan: z.number().int().min(1),
});

export const tableBlockSchema = z.object({
  kind: z.literal("table"),
  ...blockBase,
  caption: cellText.nullable(),
  columns: z
    .array(
      z.object({
        index: count,
        /** The page's header text for the column, if any. */
        label: cellText.nullable(),
        /** Inferred from the column's displayed values. */
        type: valueTypeSchema,
      }),
    )
    .max(captureLimits.maxTableColumns),
  rows: z
    .array(
      z.object({
        id: evidenceIdSchema,
        header: z.boolean(),
        /** Text of the row's header cell, when the table has row headers. */
        label: cellText.nullable(),
        contentHash: contentHashSchema,
        cells: z.array(tableCellSchema).max(captureLimits.maxTableColumns),
      }),
    )
    .max(captureLimits.maxTableRows),
  truncated: z.object({ rows: count, columns: count }),
});

export const codeBlockSchema = z.object({
  kind: z.literal("code"),
  ...blockBase,
  text: blockText,
  language: z.string().max(32).nullable(),
  lines: count,
});

export const imageBlockSchema = z.object({
  kind: z.literal("image"),
  ...blockBase,
  src: webUrl.nullable(),
  alt: cellText.nullable(),
  caption: cellText.nullable(),
  width: count,
  height: count,
});

export const recordValueSchema = z.object({
  text: cellText,
  value: typedValueSchema,
  url: webUrl.nullable(),
  datetime: z.string().max(64).nullable(),
});

/** Repeated records rendered as siblings with a common structure. */
export const datasetBlockSchema = z.object({
  kind: z.literal("dataset"),
  ...blockBase,
  fields: z
    .array(
      z.object({
        key: z.string().max(256),
        label: z.string().max(80),
        /**
         * Provenance of the label: `markup` is declared by the page (itemprop, aria-label);
         * `class-name` is inferred from a class name the page uses; `generated` is MORPH's own
         * name from the field's role and position, and is not page data.
         */
        labelSource: z.enum(["markup", "class-name", "generated"]),
        role: z.enum(["text", "link", "heading", "time", "image"]),
        /** Inferred from the displayed values; each value keeps the page's text beside it. */
        type: valueTypeSchema,
      }),
    )
    .max(captureLimits.maxRecordFields),
  records: z
    .array(
      z.object({
        id: evidenceIdSchema,
        /** Stable record identity: a record attribute, its primary link, or its content. */
        key: z.string().max(1024),
        keySource: z.enum(["attribute", "link", "content"]),
        contentHash: contentHashSchema,
        duplicateOf: evidenceIdSchema.nullable(),
        title: cellText.nullable(),
        url: webUrl.nullable(),
        /** Aligned with `fields`; null when the record has no such field (absent). */
        values: z.array(recordValueSchema.nullable()).max(captureLimits.maxRecordFields),
      }),
    )
    .max(captureLimits.maxRecords),
  truncated: count,
});

export const graphBlockSchema = z.discriminatedUnion("kind", [
  headingBlockSchema,
  paragraphBlockSchema,
  quoteBlockSchema,
  listBlockSchema,
  tableBlockSchema,
  codeBlockSchema,
  imageBlockSchema,
  datasetBlockSchema,
]);
export type GraphBlock = z.infer<typeof graphBlockSchema>;
export type GraphBlockKind = GraphBlock["kind"];

export const graphSectionSchema = z.object({
  id: sectionIdSchema,
  parentId: sectionIdSchema.nullable(),
  headingId: evidenceIdSchema,
  level: z.number().int().min(1).max(6),
  title: blockText,
  region: captureRegionSchema,
  order: count,
});
export type GraphSection = z.infer<typeof graphSectionSchema>;

/** Provenance shared by every evidence unit of one capture. */
export const captureSourceSchema = z.object({
  tabId: tabIdSchema,
  pageInstanceId: z.number().int().positive(),
  navigationEpoch: count,
  captureRevision: z.number().int().positive(),
  capturedAt: z.iso.datetime(),
  /**
   * The actual document URL. Capture admits only URLs without credentials or sensitive parameters
   * (eligibility), and the schema refuses any URL carrying credentials as a second guard.
   */
  url: z.string().max(8192).refine(withoutCredentials, "A source URL never carries credentials"),
  /** Normalized identity for deduplication only; never used for navigation. */
  canonicalUrl: z.string().max(8192),
  title: z.string().max(2000),
  lang: z.string().max(35).nullable(),
  siteName: z.string().max(2000).nullable(),
  httpStatus: z.number().int().min(100).max(599).nullable(),
});
export type CaptureSource = z.infer<typeof captureSourceSchema>;

export const pageTypeSchema = z.enum(["article", "listing", "data", "code", "mixed", "empty"]);
export type PageType = z.infer<typeof pageTypeSchema>;

export const coverageSchema = z.object({
  status: z.enum(["complete", "partial"]),
  reasons: z.array(captureLimitSchema).max(16),
  counts: z.object({
    blocks: count,
    headings: count,
    paragraphs: count,
    quotes: count,
    lists: count,
    listItems: count,
    tables: count,
    tableRows: count,
    code: count,
    images: count,
    datasets: count,
    records: count,
    links: count,
    navigationLinks: count,
    sections: count,
    words: count,
  }),
  /** Content deliberately left out, by reason. */
  excluded: z.object({
    hidden: count,
    controls: count,
    editable: count,
    sensitiveFields: count,
    footnoteMarkers: count,
    decorativeImages: count,
    unsafeLinks: count,
    redactedSecrets: count,
    affordances: count,
    linkClusters: count,
  }),
  /** Rendered content the capture cannot read. */
  unsupported: z.object({
    frames: count,
    canvas: count,
    video: count,
    audio: count,
    embeds: count,
    graphics: count,
  }),
  instructionLike: count,
});
export type Coverage = z.infer<typeof coverageSchema>;

export const captureTimingsSchema = z.object({
  budgetMs: z.number().positive(),
  /** Time inside the page's isolated world. */
  extractMs: z.number().nonnegative(),
  /** Request to extractor result, including queueing behind the page's own work. */
  scriptMs: z.number().nonnegative(),
  buildMs: z.number().nonnegative(),
  totalMs: z.number().nonnegative(),
});

export const pageGraphSchema = z.object({
  schemaVersion: z.literal(1),
  captureId: captureIdSchema,
  trust: z.literal("untrusted-web-content"),
  source: captureSourceSchema,
  /** Inferred from the composition of the blocks; MORPH's classification, not page data. */
  pageType: pageTypeSchema,
  /** As the page declares them in its metadata, or null. */
  meta: z.object({
    description: z.string().max(2000).nullable(),
    type: z.string().max(2000).nullable(),
    author: z.string().max(2000).nullable(),
    published: z.string().max(2000).nullable(),
    modified: z.string().max(2000).nullable(),
  }),
  sections: z.array(graphSectionSchema).max(captureLimits.maxBlocks),
  blocks: z.array(graphBlockSchema).max(captureLimits.maxBlocks),
  navigation: z.array(graphLinkSchema).max(captureLimits.maxNavigationLinks),
  coverage: coverageSchema,
  timings: captureTimingsSchema,
});
export type PageGraph = z.infer<typeof pageGraphSchema>;

/** Citation of one evidence unit (BOUNDARIES.md "Source reference"). */
export const sourceReferenceSchema = z.object({
  id: z.string().regex(/^src_[0-9a-f]{16}$/),
  evidenceId: evidenceIdSchema,
  /** The block holding the unit; equal to evidenceId for whole blocks. */
  blockId: evidenceIdSchema,
  unit: z.enum(["block", "table-row", "record"]),
  captureId: captureIdSchema,
  tabId: tabIdSchema,
  pageInstanceId: z.number().int().positive(),
  captureRevision: z.number().int().positive(),
  capturedAt: z.iso.datetime(),
  /** The actual page URL. */
  url: z.string().max(8192),
  /** The page URL with the source anchor's fragment, when the page provides one. */
  locator: z.string().max(8192),
  anchor: sourceAnchorSchema,
  /** Verified link target of the unit itself (a record's primary link), if any. */
  target: webUrl.nullable(),
});
export type SourceReference = z.infer<typeof sourceReferenceSchema>;

/** Difference between two captures of the same page instance, by evidence unit. */
export const graphChangesSchema = z.object({
  previousCaptureId: captureIdSchema,
  previousRevision: z.number().int().positive(),
  added: count,
  removed: count,
  changed: count,
  unchanged: count,
});
export type GraphChanges = z.infer<typeof graphChangesSchema>;

/** Why a page may not be captured. Uncertain cases are denied (AD-42). */
export const ineligibleReasonSchema = z.enum([
  "not-web-page",
  "insecure-transport",
  "private-network",
  "unverified-origin",
  "credentials-in-url",
  "sensitive-url-parameters",
  "authenticated-request",
  "authentication-required",
  "signed-in",
  "credential-form",
  "payment-form",
  "site-restriction",
  "unsupported-document",
]);
export type IneligibleReason = z.infer<typeof ineligibleReasonSchema>;

export const captureRequestSchema = z.object({
  tabId: tabIdSchema,
  /** The page instance the user asked to capture; a different current document is stale. */
  pageInstanceId: z.number().int().positive(),
});
export type CaptureRequest = z.infer<typeof captureRequestSchema>;

/** Cancels the tab's capture in flight, if any; that capture then fails with capture.cancelled. */
export const captureCancelRequestSchema = z.object({ tabId: tabIdSchema });
export type CaptureCancelRequest = z.infer<typeof captureCancelRequestSchema>;
export const captureCancelResultSchema = z.object({ cancelled: z.boolean() });

export const captureOutcomeSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("captured"),
    graph: pageGraphSchema,
    changes: graphChangesSchema.nullable(),
  }),
  z.object({
    status: z.literal("ineligible"),
    tabId: tabIdSchema,
    pageInstanceId: z.number().int().positive(),
    reasons: z.array(ineligibleReasonSchema).min(1),
  }),
]);
export type CaptureOutcome = z.infer<typeof captureOutcomeSchema>;
