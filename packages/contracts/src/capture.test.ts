import { describe, expect, test } from "vitest";
import {
  captureLimits,
  loadMoreLimits,
  rawCaptureSchema,
  rawMutationBatchSchema,
  rawScrollStepResultSchema,
  rawTargetedCaptureSchema,
} from "./capture.js";
import {
  captureOutcomeSchema,
  captureSourceSchema,
  evidenceIdSchema,
  graphLinkSchema,
  loadMoreRequestSchema,
  logicalIdSchema,
  observeRequestSchema,
} from "./page-graph.js";

const raw = () => ({
  version: 1,
  url: "https://example.com/a",
  title: "A",
  lang: "en",
  contentType: "text/html",
  meta: {
    description: null,
    siteName: null,
    type: null,
    author: null,
    published: null,
    modified: null,
    canonical: null,
  },
  signals: {
    visiblePasswordFields: 0,
    hiddenPasswordFields: 0,
    paymentFields: 0,
    oneTimeCodeFields: 0,
    signedIn: false,
    noAi: false,
  },
  withheld: false,
  blocks: [{ kind: "paragraph", region: "main", anchor: null, text: "Hello", links: [] }],
  navigation: [],
  stats: {
    elements: 1,
    hidden: 0,
    controls: 0,
    editable: 0,
    sensitiveFields: 0,
    footnoteMarkers: 0,
    decorativeImages: 0,
  },
  unsupported: { frames: 0, canvas: 0, video: 0, audio: 0, embeds: 0, graphics: 0 },
  limits: [],
  timing: { extractMs: 3 },
});

describe("raw capture schema", () => {
  test("accepts a well-formed capture", () => {
    expect(rawCaptureSchema.safeParse(raw()).success).toBe(true);
  });

  test("rejects unknown block kinds, oversized text and unknown fields' types", () => {
    const unknownKind = raw();
    unknownKind.blocks = [{ kind: "script", region: "main", anchor: null, text: "x", links: [] }];
    expect(rawCaptureSchema.safeParse(unknownKind).success).toBe(false);
    const oversized = raw();
    oversized.blocks = [
      {
        kind: "paragraph",
        region: "main",
        anchor: null,
        text: "x".repeat(captureLimits.maxBlockText + 1),
        links: [],
      },
    ];
    expect(rawCaptureSchema.safeParse(oversized).success).toBe(false);
    expect(rawCaptureSchema.safeParse({ ...raw(), version: 2 }).success).toBe(false);
  });
});

describe("page graph contract", () => {
  test("evidence ids and link targets are strictly shaped", () => {
    expect(evidenceIdSchema.safeParse("ev_0123456789abcdef").success).toBe(true);
    expect(evidenceIdSchema.safeParse("ev_0123").success).toBe(false);
    expect(
      graphLinkSchema.safeParse({ text: "x", url: "javascript:alert(1)", relation: "external" })
        .success,
    ).toBe(false);
  });

  test("a graph's source URL can never carry credentials", () => {
    const source = {
      tabId: "tab_abcdef12",
      pageInstanceId: 3,
      navigationEpoch: 1,
      captureRevision: 1,
      capturedAt: "2026-12-18T10:00:00.000Z",
      url: "https://example.com/page",
      canonicalUrl: "https://example.com/page",
      title: "Page",
      lang: null,
      siteName: null,
      httpStatus: 200,
    };
    expect(captureSourceSchema.safeParse(source).success).toBe(true);
    for (const url of ["https://user:secret@example.com/page", "https://user@example.com/", "x"])
      expect(captureSourceSchema.safeParse({ ...source, url }).success, url).toBe(false);
  });

  test("an ineligible outcome must name at least one reason", () => {
    const outcome = { status: "ineligible", tabId: "tab_abcdef12", pageInstanceId: 3, reasons: [] };
    expect(captureOutcomeSchema.safeParse(outcome).success).toBe(false);
    expect(captureOutcomeSchema.safeParse({ ...outcome, reasons: ["signed-in"] }).success).toBe(
      true,
    );
  });

  test("logical ids, observation requests, and load-more budgets enforce Phase 6 bounds", () => {
    expect(logicalIdSchema.safeParse("lg_0123456789abcdef").success).toBe(true);
    expect(logicalIdSchema.safeParse("ev_0123456789abcdef").success).toBe(false);
    expect(
      observeRequestSchema.safeParse({ tabId: "tab_abcdef12", pageInstanceId: 1, enabled: true })
        .success,
    ).toBe(true);
    // Approved limits cannot be exceeded through IPC requests.
    expect(
      loadMoreRequestSchema.safeParse({
        tabId: "tab_abcdef12",
        pageInstanceId: 1,
        maxAttempts: loadMoreLimits.maxScrollAttempts,
        maxNewRecords: loadMoreLimits.maxNewRecords,
        maxDurationMs: loadMoreLimits.maxOperationMs,
      }).success,
    ).toBe(true);
    expect(
      loadMoreRequestSchema.safeParse({
        tabId: "tab_abcdef12",
        pageInstanceId: 1,
        maxAttempts: loadMoreLimits.maxScrollAttempts + 1,
      }).success,
    ).toBe(false);
    expect(
      loadMoreRequestSchema.safeParse({
        tabId: "tab_abcdef12",
        pageInstanceId: 1,
        maxNewRecords: loadMoreLimits.maxNewRecords + 1,
      }).success,
    ).toBe(false);
    expect(
      loadMoreRequestSchema.safeParse({
        tabId: "tab_abcdef12",
        pageInstanceId: 1,
        maxDurationMs: loadMoreLimits.maxOperationMs + 1,
      }).success,
    ).toBe(false);
  });

  test("validates targeted capture, mutation batch, and scroll step payloads", () => {
    expect(
      rawTargetedCaptureSchema.safeParse({
        version: 1,
        mode: "targeted",
        url: "https://example.com/a",
        title: "A",
        contentType: "text/html",
        signals: raw().signals,
        withheld: false,
        targets: [{ token: "tgt_1", connected: true, compatible: true, blocks: raw().blocks }],
        fallbackRequired: false,
        fallbackReason: null,
        limits: [],
        timing: { extractMs: 1.2 },
      }).success,
    ).toBe(true);
    expect(
      rawMutationBatchSchema.safeParse({
        kind: "batch",
        token: "obs_1",
        seq: 1,
        rawMutations: 12,
        meaningfulMutations: 3,
        ignoredMutations: 9,
        categories: { added: 2, removed: 0, text: 1, attributes: 0, shadow: 0, lazy: 0 },
        targetTokens: ["tgt_1"],
        targetedEligible: true,
        fallbackReason: null,
        coalescedMs: 500,
        observedShadowRoots: 1,
      }).success,
    ).toBe(true);
    expect(
      rawScrollStepResultSchema.safeParse({
        target: "nested-container",
        virtualized: true,
        moved: true,
        beforeScrollTop: 0,
        afterScrollTop: 400,
        beforeScrollHeight: 2000,
        afterScrollHeight: 2400,
        clientHeight: 500,
        atBottom: false,
        endOfContent: false,
        endOfContentSignal: null,
        busy: false,
        domGrew: true,
        settleMs: 120,
      }).success,
    ).toBe(true);
  });
});
