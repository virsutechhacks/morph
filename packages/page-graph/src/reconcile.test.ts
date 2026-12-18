import {
  type GraphBlock,
  type PageGraph,
  pageGraphSchema,
  type RawBlock,
  type RawCapture,
  type RawTargetedCapture,
  rawCaptureSchema,
  reconciliationLimits,
} from "@morph/contracts";
import { describe, expect, test } from "vitest";
import { buildPageGraphWithMeta, type PageGraphBody } from "./build.js";
import { createLedger, reconcileGraphs, reconcileTargetedCapture } from "./reconcile.js";
import { sourceReference } from "./reference.js";

const URL_ = "https://shop.example.com/catalog";

type DatasetBlock = Extract<GraphBlock, { kind: "dataset" }>;
type TableBlock = Extract<GraphBlock, { kind: "table" }>;

const raw = (blocks: RawBlock[], patch: Partial<RawCapture> = {}): RawCapture =>
  rawCaptureSchema.parse({
    version: 1,
    url: URL_,
    title: "Catalog",
    lang: "en",
    contentType: "text/html",
    meta: {
      description: null,
      siteName: "Shop",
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
    blocks,
    navigation: [],
    stats: {
      elements: 50,
      hidden: 0,
      controls: 0,
      editable: 0,
      sensitiveFields: 0,
      footnoteMarkers: 0,
      decorativeImages: 0,
    },
    unsupported: { frames: 0, canvas: 0, video: 0, audio: 0, embeds: 0, graphics: 0 },
    limits: [],
    timing: { extractMs: 4 },
    ...patch,
  });

const makeSource = (rev: number) => ({
  tabId: "tab_phase601",
  pageInstanceId: 12,
  navigationEpoch: 1,
  captureRevision: rev,
  capturedAt: `2026-12-18T12:00:0${rev}.000Z`,
  httpStatus: 200,
});

const buildRev = (rev: number, blocks: RawBlock[], patch: Partial<RawCapture> = {}) =>
  buildPageGraphWithMeta(raw(blocks, patch), {
    captureId: `cap_${String(rev).padStart(32, "0")}`,
    source: makeSource(rev),
  });

const validate = (graph: PageGraphBody): PageGraph =>
  pageGraphSchema.parse({
    ...graph,
    timings: { budgetMs: 500, extractMs: 4, scriptMs: 9, buildMs: 2, totalMs: 15 },
  });

const item = (
  key: string | null,
  title: string,
  price: string,
  extra: Partial<{
    href: string | null;
    slotKey: string | null;
    posInSet: number | null;
    virtualOffset: number | null;
    badge: string | null;
  }> = {},
) => ({
  key,
  slotKey: extra.slotKey ?? null,
  posInSet: extra.posInSet ?? null,
  virtualOffset: extra.virtualOffset ?? null,
  fields: [
    {
      path: "0/h3/a",
      role: "heading" as const,
      label: "name",
      labelSource: "itemprop" as const,
      text: title,
      href: extra.href === undefined ? `https://shop.example.com/item/${key ?? title}` : extra.href,
      datetime: null,
    },
    {
      path: "0/span.price",
      role: "text" as const,
      label: "price",
      labelSource: "class" as const,
      text: price,
      href: null,
      datetime: null,
    },
    ...(extra.badge
      ? [
          {
            path: "0/span.badge",
            role: "text" as const,
            label: "badge",
            labelSource: "class" as const,
            text: extra.badge,
            href: null,
            datetime: null,
          },
        ]
      : []),
  ],
});

const datasetBlock = (
  records: ReturnType<typeof item>[],
  extra: Partial<Extract<RawBlock, { kind: "records" }>> = {},
): RawBlock => ({
  kind: "records",
  region: "main",
  anchor: null,
  period: 1,
  signature: "div.card",
  containerId: "catalog-grid",
  containerSignature: "div.grid",
  records,
  truncated: 0,
  ...extra,
});

const p = (
  text: string,
  extra: Partial<Extract<RawBlock, { kind: "paragraph" }>> = {},
): RawBlock => ({
  kind: "paragraph",
  region: "main",
  anchor: null,
  text,
  links: [],
  ...extra,
});

const h = (level: number, text: string): RawBlock => ({
  kind: "heading",
  region: "main",
  anchor: null,
  level,
  text,
  links: [],
});

describe("record identity, versioning and historical lineage", () => {
  test("preserves stable logicalId across edits, increments evidenceVersion and keeps history", () => {
    const b1 = buildRev(1, [
      datasetBlock([
        item("p-1", "Notebook", "$12.00"),
        item("p-2", "Pen", "$34.00"),
        item("p-3", "Folder", "$18.00"),
      ]),
    ]);
    const ledger = createLedger(b1.graph, b1.meta);

    // Rev 2: price of p-2 updated from $34.00 -> $29.00.
    const b2 = buildRev(2, [
      datasetBlock([
        item("p-1", "Notebook", "$12.00"),
        item("p-2", "Pen", "$29.00"),
        item("p-3", "Folder", "$18.00"),
      ]),
    ]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    const ds1 = b1.graph.blocks[0] as DatasetBlock;
    const ds2 = g2.blocks[0] as DatasetBlock;

    expect(r2.changes).toMatchObject({ changed: 1, unchanged: 2, added: 0, removed: 0, moved: 0 });
    // Unchanged record keeps logicalId, id, version 1, firstSeenRevision 1, lastSeenRevision 2.
    expect(ds2.records[0]).toMatchObject({
      logicalId: ds1.records[0]?.logicalId,
      id: ds1.records[0]?.id,
      evidenceVersion: 1,
      previousEvidenceId: null,
      firstSeenRevision: 1,
      lastSeenRevision: 2,
      presence: "present",
    });
    // Edited record keeps logicalId, gets new versioned id, v2, and links previousEvidenceId.
    expect(ds2.records[1]?.logicalId).toBe(ds1.records[1]?.logicalId);
    expect(ds2.records[1]?.id).not.toBe(ds1.records[1]?.id);
    expect(ds2.records[1]).toMatchObject({
      evidenceVersion: 2,
      previousEvidenceId: ds1.records[1]?.id,
      firstSeenRevision: 1,
      lastSeenRevision: 2,
      presence: "present",
    });
    // Superseded v1 evidence is preserved in historicalEvidence, never silently overwritten.
    expect(g2.historicalEvidence).toHaveLength(1);
    expect(g2.historicalEvidence[0]).toMatchObject({
      evidenceId: ds1.records[1]?.id,
      logicalId: ds1.records[1]?.logicalId,
      evidenceVersion: 1,
      reason: "updated",
      supersededAtRevision: 2,
    });
    // Durable-ready sourceReference resolves both active v2 and historical v1 evidence!
    const refV2 = ds2.records[1] ? sourceReference(g2, ds2.records[1].id) : null;
    const refV1 = ds1.records[1] ? sourceReference(g2, ds1.records[1].id) : null;
    expect(refV2).toMatchObject({
      logicalId: ds1.records[1]?.logicalId,
      evidenceVersion: 2,
      presence: "present",
      canonicalUrl: URL_,
    });
    expect(refV1).toMatchObject({
      logicalId: ds1.records[1]?.logicalId,
      evidenceVersion: 1,
      presence: "removed",
      captureId: b1.graph.captureId,
    });

    // Rev 3: revert p-2 back to $34.00 -> must mint v3 (distinct from v1) and keep v2 in history.
    const b3 = buildRev(3, [
      datasetBlock([
        item("p-1", "Notebook", "$12.00"),
        item("p-2", "Pen", "$34.00"),
        item("p-3", "Folder", "$18.00"),
      ]),
    ]);
    const r3 = reconcileGraphs(g2, b3.graph, { ledger: r2.ledger, nextMeta: b3.meta });
    const g3 = validate(r3.graph);
    const ds3 = g3.blocks[0] as DatasetBlock;
    expect(ds3.records[1]?.logicalId).toBe(ds1.records[1]?.logicalId);
    expect(ds3.records[1]?.evidenceVersion).toBe(3);
    expect(ds3.records[1]?.previousEvidenceId).toBe(ds2.records[1]?.id);
    expect(ds3.records[1]?.id).not.toBe(ds1.records[1]?.id);
    expect(g3.historicalEvidence).toHaveLength(2);
  });

  test("edited paragraph preserves logicalId and links predecessor evidence", () => {
    const b1 = buildRev(1, [h(1, "Guide"), p("Install with your package manager today.")]);
    const ledger = createLedger(b1.graph, b1.meta);
    const b2 = buildRev(2, [h(1, "Guide"), p("Install with one single command instead.")]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    expect(g2.blocks[1]?.logicalId).toBe(b1.graph.blocks[1]?.logicalId);
    expect(g2.blocks[1]?.id).not.toBe(b1.graph.blocks[1]?.id);
    expect(g2.blocks[1]?.evidenceVersion).toBe(2);
    expect(g2.blocks[1]?.previousEvidenceId).toBe(b1.graph.blocks[1]?.id);
    expect(r2.changes).toMatchObject({ changed: 1, unchanged: 1, added: 0, removed: 0 });
  });

  test("reordered records and cross-section block moves are counted as moved, not duplicated", () => {
    const b1 = buildRev(1, [
      h(2, "First"),
      p("A detailed paragraph describing caching guarantees in depth.", { ownId: "para-cache" }),
      h(2, "Second"),
      datasetBlock([
        item("p-1", "Alpha", "$10"),
        item("p-2", "Beta", "$20"),
        item("p-3", "Gamma", "$30"),
        item("p-4", "Delta", "$40"),
      ]),
    ]);
    const ledger = createLedger(b1.graph, b1.meta);
    // Move paragraph from First to Second section, and move p-4 ahead of p-1..p-3.
    const b2 = buildRev(2, [
      h(2, "First"),
      h(2, "Second"),
      p("A detailed paragraph describing caching guarantees in depth.", { ownId: "para-cache" }),
      datasetBlock([
        item("p-4", "Delta", "$40"),
        item("p-1", "Alpha", "$10"),
        item("p-2", "Beta", "$20"),
        item("p-3", "Gamma", "$30"),
      ]),
    ]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    validate(r2.graph);
    expect(r2.changes).toMatchObject({ moved: 2, added: 0, removed: 0, changed: 0 });
    expect(r2.graph.blocks[2]?.logicalId).toBe(b1.graph.blocks[1]?.logicalId);
  });

  test("never merges identical text alone and reports key collisions honestly", () => {
    const b1 = buildRev(1, [
      datasetBlock([
        item("dup-key", "Widget", "$10", { href: "https://shop.example.com/same" }),
        item("dup-key", "Widget", "$10", { href: "https://shop.example.com/same" }),
        item("unique-key", "Gadget", "$20"),
      ]),
    ]);
    const ds1 = b1.graph.blocks[0] as DatasetBlock;
    // Colliding attribute + link keys fall back to content-scoped distinct identities (never merged).
    expect(ds1.records).toHaveLength(3);
    expect(new Set(ds1.records.map((r) => r.logicalId)).size).toBe(3);
    expect(ds1.records[0]?.identityConfidence).toBe("ambiguous");
    expect(ds1.records[1]?.duplicateOf).toBe(ds1.records[0]?.id);
    expect(b1.meta.blocks.get(ds1.id)?.keyCollisions).toBe(2);

    // Two distinct short paragraphs with identical text in different sections stay distinct.
    const p1 = buildRev(1, [h(2, "A"), p("Yes"), h(2, "B")]);
    const pLedger = createLedger(p1.graph, p1.meta);
    const p2 = buildRev(2, [h(2, "A"), h(2, "B"), p("Yes")]);
    const pr = reconcileGraphs(p1.graph, p2.graph, {
      ledger: pLedger,
      prevMeta: p1.meta,
      nextMeta: p2.meta,
    });
    // Short generic text (<24 chars, no ownId, no link) is NOT inferred as the same identity across sections.
    expect(pr.changes).toMatchObject({ added: 1, removed: 1, moved: 0 });
  });
});

describe("virtualization, recycled DOM nodes and reinsertion", () => {
  test("recycled DOM nodes retain previously-observed records and prevent duplicates on scroll-back", () => {
    const virt = (scrollTop: number) => ({
      detected: true,
      ariaSetSize: 20,
      ariaRowCount: null,
      positionedItems: true,
      hasSpacers: true,
      scrollTop,
      scrollHeight: 2000,
      clientHeight: 300,
    });

    // Window 1 (scrollTop 0): 4 recycled slots holding items 1..4
    const b1 = buildRev(1, [
      datasetBlock(
        [
          item("slot-0", "Item 1", "$10", {
            href: "https://shop.example.com/i/1",
            posInSet: 1,
            virtualOffset: 0,
          }),
          item("slot-1", "Item 2", "$20", {
            href: "https://shop.example.com/i/2",
            posInSet: 2,
            virtualOffset: 100,
          }),
          item("slot-2", "Item 3", "$30", {
            href: "https://shop.example.com/i/3",
            posInSet: 3,
            virtualOffset: 200,
          }),
          item("slot-3", "Item 4", "$40", {
            href: "https://shop.example.com/i/4",
            posInSet: 4,
            virtualOffset: 300,
          }),
        ],
        { virtualization: virt(0) },
      ),
    ]);
    expect(b1.graph.coverage.status).toBe("partial");
    expect(b1.graph.coverage.reasons).toContain("virtualized");
    const ledger = createLedger(b1.graph, b1.meta);
    const ds1 = b1.graph.blocks[0] as DatasetBlock;

    // Window 2 (scrollTop 200): SAME 4 DOM slots recycled to hold items 3..6!
    const b2 = buildRev(2, [
      datasetBlock(
        [
          item("slot-0", "Item 3", "$30", {
            href: "https://shop.example.com/i/3",
            posInSet: 3,
            virtualOffset: 200,
          }),
          item("slot-1", "Item 4", "$40", {
            href: "https://shop.example.com/i/4",
            posInSet: 4,
            virtualOffset: 300,
          }),
          item("slot-2", "Item 5", "$50", {
            href: "https://shop.example.com/i/5",
            posInSet: 5,
            virtualOffset: 400,
          }),
          item("slot-3", "Item 6", "$60", {
            href: "https://shop.example.com/i/6",
            posInSet: 6,
            virtualOffset: 500,
          }),
        ],
        { virtualization: virt(200) },
      ),
    ]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    const ds2 = g2.blocks[0] as DatasetBlock;

    expect(r2.changes.recycledNodesDetected).toBeGreaterThanOrEqual(2);
    expect(r2.changes.removed).toBe(0); // Virtualization is NOT deletion!
    expect(r2.changes.added).toBe(2); // Items 5 & 6
    expect(r2.changes.previouslyObserved).toBe(2); // Items 1 & 2 retained!
    expect(ds2.records).toHaveLength(6);
    expect(ds2.records.map((r) => [r.title, r.presence])).toEqual([
      ["Item 1", "previously-observed"],
      ["Item 2", "previously-observed"],
      ["Item 3", "present"],
      ["Item 4", "present"],
      ["Item 5", "present"],
      ["Item 6", "present"],
    ]);
    // Item 3 kept its original logicalId even though it moved from slot-2 to slot-0!
    expect(ds2.records[2]?.logicalId).toBe(ds1.records[2]?.logicalId);
    expect(ds2.records[2]?.evidenceVersion).toBe(1);

    // Window 3 (scroll back up to scrollTop 0): slots show items 1..4 again -> ZERO duplicates!
    const b3 = buildRev(3, [
      datasetBlock(
        [
          item("slot-0", "Item 1", "$10", {
            href: "https://shop.example.com/i/1",
            posInSet: 1,
            virtualOffset: 0,
          }),
          item("slot-1", "Item 2", "$20", {
            href: "https://shop.example.com/i/2",
            posInSet: 2,
            virtualOffset: 100,
          }),
          item("slot-2", "Item 3", "$30", {
            href: "https://shop.example.com/i/3",
            posInSet: 3,
            virtualOffset: 200,
          }),
          item("slot-3", "Item 4", "$40", {
            href: "https://shop.example.com/i/4",
            posInSet: 4,
            virtualOffset: 300,
          }),
        ],
        { virtualization: virt(0) },
      ),
    ]);
    const r3 = reconcileGraphs(g2, b3.graph, { ledger: r2.ledger, nextMeta: b3.meta });
    const g3 = validate(r3.graph);
    const ds3 = g3.blocks[0] as DatasetBlock;

    expect(ds3.records).toHaveLength(6);
    expect(r3.changes.added).toBe(0);
    expect(r3.changes.reappeared).toBe(2);
    expect(r3.changes.duplicatesAvoided).toBe(2);
    expect(ds3.records.map((r) => [r.title, r.presence])).toEqual([
      ["Item 1", "present"],
      ["Item 2", "present"],
      ["Item 3", "present"],
      ["Item 4", "present"],
      ["Item 5", "previously-observed"],
      ["Item 6", "previously-observed"],
    ]);
    expect(ds3.records[0]?.logicalId).toBe(ds1.records[0]?.logicalId);
    expect(ds3.records[1]?.logicalId).toBe(ds1.records[1]?.logicalId);
  });

  test("multi-step recycled virtualized scrolling never collides logicalIds across windows", () => {
    const virt = (scrollTop: number) => ({
      detected: true,
      ariaSetSize: 30,
      ariaRowCount: null,
      positionedItems: true,
      hasSpacers: true,
      scrollTop,
      scrollHeight: 2400,
      clientHeight: 320,
    });
    const windowItems = (start: number) =>
      Array.from({ length: 8 }, (_, s) => {
        const idx = start + s + 1;
        return item(`slot-${s}`, `Virtual Item ${idx}`, `$${9 + idx}.00`, {
          href: `https://shop.example.com/vitem/${idx}`,
          slotKey: `slot-${s}`,
          posInSet: idx,
          virtualOffset: (idx - 1) * 80,
        });
      });

    const b1 = buildRev(1, [datasetBlock(windowItems(0), { virtualization: virt(0) })]);
    let ledger = createLedger(b1.graph, b1.meta);
    let graph = b1.graph;
    for (const [rev, start, scrollTop] of [
      [2, 3, 270],
      [3, 6, 540],
      [4, 10, 810],
    ] as const) {
      const next = buildRev(rev, [
        datasetBlock(windowItems(start), { virtualization: virt(scrollTop) }),
      ]);
      const res = reconcileGraphs(graph, next.graph, { ledger, nextMeta: next.meta });
      graph = res.graph;
      ledger = res.ledger;
    }
    const downDs = validate(graph).blocks[0] as DatasetBlock;
    expect(downDs.records).toHaveLength(18);
    expect(new Set(downDs.records.map((r) => r.logicalId)).size).toBe(18);

    // Scroll all the way back to top: all 18 records stay intact, items 1..8 become present, 0 added.
    const back = buildRev(5, [datasetBlock(windowItems(0), { virtualization: virt(0) })]);
    const backRes = reconcileGraphs(graph, back.graph, { ledger, nextMeta: back.meta });
    const backDs = validate(backRes.graph).blocks[0] as DatasetBlock;
    expect(backDs.records).toHaveLength(18);
    expect(new Set(backDs.records.map((r) => r.logicalId)).size).toBe(18);
    expect(backRes.changes.added).toBe(0);
    expect(backRes.changes.reappeared).toBe(8);
  });

  test("distinguishes explicit interior deletion from virtualization and handles reinsertion", () => {
    const b1 = buildRev(1, [
      datasetBlock([
        item("p-1", "One", "$1"),
        item("p-2", "Two", "$2"),
        item("p-3", "Three", "$3"),
      ]),
    ]);
    const ledger = createLedger(b1.graph, b1.meta);
    const ds1 = b1.graph.blocks[0] as DatasetBlock;

    // Rev 2: p-2 explicitly removed while non-virtualized list is stationary.
    const b2 = buildRev(2, [datasetBlock([item("p-1", "One", "$1"), item("p-3", "Three", "$3")])]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    expect(r2.changes).toMatchObject({ removed: 1, unchanged: 2, previouslyObserved: 0 });
    expect(g2.historicalEvidence[0]).toMatchObject({
      logicalId: ds1.records[1]?.logicalId,
      reason: "removed",
    });

    // Rev 3: p-2 reinserted with an updated price -> recovers original logicalId & increments v2!
    const b3 = buildRev(3, [
      datasetBlock([
        item("p-1", "One", "$1"),
        item("p-2", "Two", "$2.50"),
        item("p-3", "Three", "$3"),
      ]),
    ]);
    const r3 = reconcileGraphs(g2, b3.graph, { ledger: r2.ledger, nextMeta: b3.meta });
    const g3 = validate(r3.graph);
    const ds3 = g3.blocks[0] as DatasetBlock;
    expect(r3.changes).toMatchObject({ reappeared: 1, changed: 1, added: 0 });
    expect(ds3.records[1]?.logicalId).toBe(ds1.records[1]?.logicalId);
    expect(ds3.records[1]?.evidenceVersion).toBe(2);
    expect(ds3.records[1]?.previousEvidenceId).toBe(ds1.records[1]?.id);
  });

  test("recognizes newly discovered datasets and aligns evolving field schemas", () => {
    const b1 = buildRev(1, [
      datasetBlock([item("p-1", "One", "$10", { badge: "Sale" }), item("p-2", "Two", "$20")]),
    ]);
    const ledger = createLedger(b1.graph, b1.meta);

    const b2 = buildRev(2, [
      datasetBlock([
        item("p-1", "One", "$10"),
        item("p-2", "Two", "$20"),
        item("p-3", "Three", "$30"),
      ]),
      datasetBlock([item("r-1", "Rec A", "$5"), item("r-2", "Rec B", "$6")], {
        containerId: "recommended-grid",
        region: "complementary",
      }),
    ]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    expect(r2.changes.newDatasets).toBe(1);
    expect(g2.blocks.filter((b) => b.kind === "dataset")).toHaveLength(2);
  });

  test("optional column threshold changes during infinite scroll do not spuriously update unchanged records", () => {
    // 5 initial records where 1 carries an optional badge (1/5 = 20% -> column included in kept).
    const initial = [
      item(null, "Quote 1", "Author 1", { badge: "Featured" }),
      item(null, "Quote 2", "Author 2"),
      item(null, "Quote 3", "Author 3"),
      item(null, "Quote 4", "Author 4"),
      item(null, "Quote 5", "Author 5"),
    ];
    const b1 = buildRev(1, [datasetBlock(initial)]);
    const ledger = createLedger(b1.graph, b1.meta);

    // Append 5 more keyless records without badges -> badge drops below 20% (1/10 < 2 -> dropped).
    const grown = [
      ...initial,
      item(null, "Quote 6", "Author 6"),
      item(null, "Quote 7", "Author 7"),
      item(null, "Quote 8", "Author 8"),
      item(null, "Quote 9", "Author 9"),
      item(null, "Quote 10", "Author 10"),
    ];
    const b2 = buildRev(2, [datasetBlock(grown)]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g1 = validate(b1.graph);
    const g2 = validate(r2.graph);
    const ds1 = g1.blocks[0] as DatasetBlock;
    const ds2 = g2.blocks[0] as DatasetBlock;
    expect(r2.changes.added).toBe(5);
    expect(r2.changes.changed).toBe(0);
    expect(ds2.records.slice(0, 5).map((r) => r.logicalId)).toEqual(
      ds1.records.map((r) => r.logicalId),
    );
    expect(ds2.records.slice(0, 5).map((r) => r.evidenceVersion)).toEqual([1, 1, 1, 1, 1]);
  });

  test("enforces memory bounds on retained virtualized records and reports partial coverage", () => {
    const virt = (scrollTop: number) => ({
      detected: true,
      ariaSetSize: 1500,
      ariaRowCount: null,
      positionedItems: true,
      hasSpacers: true,
      scrollTop,
      scrollHeight: 50_000,
      clientHeight: 500,
    });
    const batch = (start: number, count: number) =>
      Array.from({ length: count }, (_, i) => {
        const n = start + i;
        return item(`rec-${n}`, `Item ${n}`, `$${n}`, {
          href: `https://shop.example.com/item/rec-${n}`,
          posInSet: n + 1,
          virtualOffset: n * 40,
        });
      });

    const current = buildRev(1, [datasetBlock(batch(0, 400), { virtualization: virt(0) })]);
    let ledger = createLedger(current.graph, current.meta);
    let graph = current.graph;

    // Scroll through 3 disjoint windows of 400 records (1200 > maxRecordsPerDataset 1000).
    for (let step = 1; step <= 2; step++) {
      const next = buildRev(step + 1, [
        datasetBlock(batch(step * 400, 400), { virtualization: virt(step * 16_000) }),
      ]);
      const res = reconcileGraphs(graph, next.graph, { ledger, nextMeta: next.meta });
      graph = res.graph;
      ledger = res.ledger;
    }

    const validated = validate(graph);
    const ds = validated.blocks[0] as DatasetBlock;
    expect(ds.records.length).toBeLessThanOrEqual(reconciliationLimits.maxRecordsPerDataset);
    expect(ds.evictedPreviouslyObserved).toBe(200);
    expect(validated.coverage.status).toBe("partial");
    expect(validated.coverage.reasons).toContain("retained-records");
    // All 400 currently present records are kept.
    expect(ds.records.filter((r) => r.presence === "present")).toHaveLength(400);
  });
});

describe("table reconciliation and targeted capture patching", () => {
  test("table rows match by rowKey and row header across reorder and edit", () => {
    const cell = (text: string, header = false) => ({
      text,
      links: [],
      header,
      scope: header ? ("row" as const) : null,
      colspan: 1,
      rowspan: 1,
    });
    const b1 = buildRev(1, [
      {
        kind: "table",
        region: "main",
        anchor: null,
        containerId: "metrics",
        caption: "Metrics",
        rows: [
          { section: "head", cells: [cell("Region", true), cell("Q1", true)] },
          { section: "body", key: "row-north", cells: [cell("North", true), cell("$100")] },
          { section: "body", key: "row-south", cells: [cell("South", true), cell("$200")] },
        ],
        truncatedRows: 0,
        truncatedColumns: 0,
      },
    ]);
    const ledger = createLedger(b1.graph, b1.meta);
    const t1 = b1.graph.blocks[0] as TableBlock;

    // Swap North and South AND update North's Q1 value.
    const b2 = buildRev(2, [
      {
        kind: "table",
        region: "main",
        anchor: null,
        containerId: "metrics",
        caption: "Metrics",
        rows: [
          { section: "head", cells: [cell("Region", true), cell("Q1", true)] },
          { section: "body", key: "row-south", cells: [cell("South", true), cell("$200")] },
          { section: "body", key: "row-north", cells: [cell("North", true), cell("$150")] },
        ],
        truncatedRows: 0,
        truncatedColumns: 0,
      },
    ]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    const t2 = g2.blocks[0] as TableBlock;
    expect(t2.rows[1]?.logicalId).toBe(t1.rows[2]?.logicalId);
    expect(t2.rows[2]?.logicalId).toBe(t1.rows[1]?.logicalId);
    expect(t2.rows[2]?.evidenceVersion).toBe(2);
    expect(t2.rows[2]?.previousEvidenceId).toBe(t1.rows[1]?.id);
  });

  test("targeted capture patches only the mutated container and falls back on structural change", () => {
    const b1 = buildRev(1, [
      h(1, "Catalog"),
      p("Static intro paragraph untouched by mutations."),
      datasetBlock([item("p-1", "One", "$10"), item("p-2", "Two", "$20")], {
        targetToken: "tgt_ds1",
      }),
    ]);
    const ledger = createLedger(b1.graph, b1.meta);
    const ds1 = b1.graph.blocks[2] as DatasetBlock;

    const targeted: RawTargetedCapture = {
      version: 1,
      mode: "targeted",
      url: URL_,
      title: "Catalog",
      contentType: "text/html",
      signals: raw([]).signals,
      withheld: false,
      targets: [
        {
          token: "tgt_ds1",
          connected: true,
          compatible: true,
          blocks: [
            datasetBlock(
              [item("p-1", "One", "$12"), item("p-2", "Two", "$20"), item("p-3", "Three", "$30")],
              { targetToken: "tgt_ds1" },
            ),
          ],
        },
      ],
      fallbackRequired: false,
      fallbackReason: null,
      limits: [],
      timing: { extractMs: 1.5 },
    };

    const res = reconcileTargetedCapture(b1.graph, targeted, {
      captureId: `cap_${"2".padStart(32, "0")}`,
      source: makeSource(2),
      ledger,
    });
    expect(res.fallbackRequired).toBe(false);
    if (res.fallbackRequired) return;
    const g2 = validate(res.graph);
    expect(res.changes).toMatchObject({
      captureMode: "targeted",
      added: 1,
      changed: 1,
      removed: 0,
    });
    // Untouched intro paragraph kept exact id & lastSeenRevision=1; mutated dataset advanced to rev 2.
    expect(g2.blocks[1]?.id).toBe(b1.graph.blocks[1]?.id);
    const ds2 = g2.blocks[2] as DatasetBlock;
    expect(ds2.logicalId).toBe(ds1.logicalId);
    expect(ds2.records[0]?.logicalId).toBe(ds1.records[0]?.logicalId);
    expect(ds2.records[0]?.evidenceVersion).toBe(2);

    // Structural change (disconnected target) triggers honest fallback.
    const firstTarget = targeted.targets[0];
    if (!firstTarget) throw new Error("expected first target");
    const disconnected = reconcileTargetedCapture(
      g2,
      { ...targeted, targets: [{ ...firstTarget, connected: false }] },
      { captureId: `cap_${"3".padStart(32, "0")}`, source: makeSource(3), ledger: res.ledger },
    );
    expect(disconnected).toEqual({ fallbackRequired: true, reason: "target-incompatible" });
  });

  test("reports ambiguous collection identity honestly when identical datasets tie", () => {
    const anonDataset = (records: ReturnType<typeof item>[]) =>
      datasetBlock(records, { containerId: null, containerSignature: "div.feed" });
    const b1 = buildRev(1, [
      anonDataset([item("a1", "Alpha 1", "$1"), item("a2", "Alpha 2", "$2")]),
      anonDataset([item("b1", "Beta 1", "$3"), item("b2", "Beta 2", "$4")]),
    ]);
    const ledger = createLedger(b1.graph, b1.meta);

    // Rev 2: completely new records in one anonymous feed matching both prior feeds identically.
    const b2 = buildRev(2, [
      anonDataset([item("c1", "Gamma 1", "$5"), item("c2", "Gamma 2", "$6")]),
    ]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    const ds = g2.blocks[0] as DatasetBlock;
    expect(ds.collectionAmbiguous).toBe(true);
    expect(ds.identityConfidence).toBe("ambiguous");
    expect(r2.changes.ambiguousMatches).toBeGreaterThanOrEqual(1);
  });

  test("treats stationary interior deletion in a virtualized list as explicit removal", () => {
    const virt = {
      detected: true,
      ariaSetSize: 20,
      ariaRowCount: null,
      positionedItems: true,
      hasSpacers: true,
      scrollTop: 200,
      scrollHeight: 2000,
      clientHeight: 300,
    };
    const b1 = buildRev(1, [
      datasetBlock(
        [
          item("v-10", "Item 10", "$10", { virtualOffset: 200 }),
          item("v-11", "Item 11", "$11", { virtualOffset: 250 }),
          item("v-12", "Item 12", "$12", { virtualOffset: 300 }),
        ],
        { virtualization: virt },
      ),
    ]);
    const ledger = createLedger(b1.graph, b1.meta);
    // Scroll stayed at 200, v-10 and v-12 remained present, v-11 disappeared from the middle.
    const b2 = buildRev(2, [
      datasetBlock(
        [
          item("v-10", "Item 10", "$10", { virtualOffset: 200 }),
          item("v-12", "Item 12", "$12", { virtualOffset: 300 }),
        ],
        { virtualization: virt },
      ),
    ]);
    const r2 = reconcileGraphs(b1.graph, b2.graph, {
      ledger,
      prevMeta: b1.meta,
      nextMeta: b2.meta,
    });
    const g2 = validate(r2.graph);
    expect(r2.changes).toMatchObject({ removed: 1, previouslyObserved: 0, unchanged: 2 });
    expect(g2.historicalEvidence[0]).toMatchObject({ reason: "removed" });
  });
});
