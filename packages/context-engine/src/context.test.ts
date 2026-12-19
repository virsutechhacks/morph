import type { SearchResult, SnapshotKey } from "@morph/contracts";
import { expect, test } from "vitest";
import * as engine from "./index.js";

const sessionId = crypto.randomUUID();
function source(tabId: string, n: number, size = 10): SearchResult {
  const key: SnapshotKey = {
    sessionId,
    snapshotId: crypto.randomUUID(),
    tabId,
    pageInstanceId: 1,
    navigationEpoch: 1,
    captureId: `cap_${"1".repeat(32)}`,
    captureRevision: 2,
  };
  const capturedAt = "2026-12-19T00:00:00.000Z",
    url = "https://example.org/";
  const coverage = {
    status: "complete" as const,
    reasons: [],
    counts: {
      blocks: n,
      headings: 0,
      paragraphs: n,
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
      navigationLinks: 0,
      sections: 0,
      words: n,
    },
    excluded: {
      hidden: 0,
      controls: 0,
      editable: 0,
      sensitiveFields: 0,
      footnoteMarkers: 0,
      decorativeImages: 0,
      unsafeLinks: 0,
      redactedSecrets: 0,
      affordances: 0,
      linkClusters: 0,
    },
    unsupported: { frames: 0, canvas: 0, video: 0, audio: 0, embeds: 0, graphics: 0 },
    instructionLike: 0,
  };
  return {
    source: {
      key,
      title: "Page",
      url,
      capturedAt,
      pageType: "article",
      coverage,
      retention: "session",
      units: n,
      history: 0,
      truncatedHistory: 0,
    },
    limited: false,
    hits: Array.from({ length: n }, (_, order) => {
      const hash = String(order).padStart(16, "0");
      return {
        reference: {
          ...key,
          capturedAt,
          id: `src_${hash}`,
          logicalId: `lg_${hash}`,
          blockLogicalId: `lg_${hash}`,
          evidenceId: `ev_${hash}`,
          blockId: `ev_${hash}`,
          evidenceVersion: 1,
          contentHash: hash,
          unit: "block",
          url,
          canonicalUrl: url,
          locator: url,
          anchor: { fragment: null, quote: "text" },
          target: null,
          presence: "present",
        },
        previousEvidenceId: null,
        confidence: "strong",
        text: `${order} ${"花".repeat(size)}`,
        order,
        fields: [],
        headings: [],
        kind: "paragraph",
        region: "main",
        lastSeenRevision: 2,
        instructionLike: false,
        lexical: order + 1,
        headingMatches: 0,
      };
    }),
  };
}
const request = (...items: SearchResult[]) => ({
  objective: "flowers",
  sources: items.map((i) => i.source.key),
});
const run = (...items: SearchResult[]) =>
  engine.assembleContext(
    request(...items),
    async (key) => items.find((i) => i.source.key.tabId === key.tabId) as SearchResult,
    () => true,
  );
test("serializes all provenance inside the single-tab budget and preserves rank and document order", async () => {
  expect(engine.assembleContext).toBeDefined();
  const a = source("tab_aaaaaa", 60, 400);
  const { pack } = await run(a);
  expect(pack).toEqual((await run(a)).pack);
  expect(pack.budget).toBe(12000);
  expect(pack.estimatedTokens).toBe(Buffer.byteLength(JSON.stringify(pack)));
  expect(pack.estimatedTokens).toBeLessThanOrEqual(12000);
  expect(pack.truncated).toBe(true);
  expect(pack.records.length).toBeGreaterThan(1);
  expect(pack.records.at(-1)?.order).toBe(59);
  expect(pack.records.at(-1)?.rank).toBe(1);
  expect(pack.excluded[0]?.budget).toBe(60 - pack.records.length);
});
test("source diversity survives disproportionate scores and same URL evidence", async () => {
  const a = source("tab_aaaaaa", 80, 800),
    b = source("tab_bbbbbb", 3, 300);
  const { pack } = await run(a, b);
  expect(new Set(pack.records.map((r) => r.reference.tabId))).toEqual(
    new Set(["tab_aaaaaa", "tab_bbbbbb"]),
  );
  expect(pack.estimatedTokens).toBeLessThanOrEqual(24000);
  expect(pack.budget).toBe(24000);
});
test("navigation while awaiting retrieval and wrong-source rows fail closed", async () => {
  const a = source("tab_aaaaaa", 1),
    b = source("tab_bbbbbb", 1);
  let current = true;
  await expect(
    engine.assembleContext(
      request(a),
      async () => {
        current = false;
        return a;
      },
      () => current,
    ),
  ).rejects.toThrow(/changed/);
  await expect(
    engine.assembleContext(
      request(a),
      async () => b,
      () => true,
    ),
  ).rejects.toThrow(/changed/);
  a.hits[0].reference = b.hits[0].reference;
  await expect(run(a)).rejects.toThrow(/changed/);
});
test("headings, presence, repeated text and instruction flags survive deterministic selection", async () => {
  const a = source("tab_aaaaaa", 3);
  a.hits[0].headingMatches = 2;
  a.hits[0].instructionLike = true;
  a.hits[1].text = a.hits[0].text;
  a.hits[2].reference.presence = "previously-observed";
  const { pack } = await run(a);
  expect(pack.records).toHaveLength(2);
  expect(pack.records[0]).toMatchObject({ rank: 1, instructionLike: true });
  expect(pack.excluded[0].duplicates).toBe(1);
  expect(pack.limitations).toContain("previously-observed");
  expect(pack.objective).toBe("flowers");
});
test("oversize records stay whole and do not block a later fitting match", async () => {
  const a = source("tab_aaaaaa", 2);
  a.hits[1].text = "花".repeat(12000);
  const { pack } = await run(a);
  expect(pack.records.map((r) => r.order)).toEqual([0]);
  expect(pack.truncated).toBe(true);
});

test("keeps displayed values, qualifiers and missing fields while flagging potential conflicts", async () => {
  const a = source("tab_aaaaaa", 2),
    b = source("tab_bbbbbb", 1);
  for (const [row, number, unit, currency] of [
    [a.hits[0], 5, "kg", "USD"],
    [a.hits[1], 8, "kg", "USD"],
    [b.hits[0], 7, "g", "EUR"],
  ] as const) {
    if (!row) throw new Error("Missing fixture");
    row.fields = [
      { label: "Item", labelSource: "markup", text: "Flower", value: null, url: null },
      {
        label: "Price",
        labelSource: "markup",
        text: `about ${number}`,
        url: null,
        value: {
          type: "currency",
          number,
          numberMax: null,
          unit,
          currency,
          date: null,
          flag: null,
          qualifier: "approximate",
        },
      },
      { label: "Tax", labelSource: "markup", text: null, value: null, url: null },
    ];
  }
  const { pack } = await run(a, b);
  expect(pack.limitations).toEqual(
    expect.arrayContaining([
      "mixed-currencies",
      "mixed-units",
      "missing-values",
      "potential-conflict",
    ]),
  );
  expect(pack.records[0]?.fields[1]).toMatchObject({
    text: "about 5",
    value: { qualifier: "approximate" },
  });
});
