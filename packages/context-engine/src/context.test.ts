import { modelCost, type SearchResult, type SnapshotKey } from "@morph/contracts";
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
test("counts model-visible bytes inside the single-tab budget and preserves rank and document order", async () => {
  expect(engine.assembleContext).toBeDefined();
  const a = source("tab_aaaaaa", 60, 400);
  const { pack } = await run(a);
  expect(pack).toEqual((await run(a)).pack);
  expect(pack.budget).toBe(12000);
  expect(pack.schemaVersion).toBe(2);
  expect(pack.estimatedTokens).toBe(modelCost(pack));
  expect(pack.localBytes).toBe(Buffer.byteLength(JSON.stringify(pack)));
  expect(pack.localBytes).toBeGreaterThan(pack.estimatedTokens);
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

// Phase 9 limitation: a Hacker News list fit only three records because every plain-text
// field carried an empty typed value and the dataset header repeated the field labels.
function stories(n: number): SearchResult {
  const result = source("tab_aaaaaa", n + 1, 1);
  const text = (
    type: "text" | "quantity",
    number: number | null = null,
    unit = null as string | null,
  ) => ({
    type,
    number,
    numberMax: null,
    unit,
    currency: null,
    date: null,
    flag: null,
    qualifier: null,
  });
  const [header, ...records] = result.hits;
  if (!header) throw new Error("Missing fixture");
  header.kind = "dataset";
  header.text = "Rank | Title | Site | Points | User | Age | Comments";
  header.lexical = 10 ** 9;
  header.headingMatches = 3;
  records.forEach((r, i) => {
    r.kind = "dataset";
    r.reference.unit = "record";
    r.reference.blockId = header.reference.evidenceId;
    r.fields = [
      ["Rank", `${i + 1}.`, text("quantity", i + 1, null), null],
      ["Title", `Story number ${i} about software`, text("text"), `https://example.com/${i}`],
      ["Site", "example.com", text("text"), null],
      ["Points", `${100 + i} points`, text("quantity", 100 + i, "points"), null],
      ["User", `user${i}`, text("text"), null],
      ["Age", "3 hours ago", text("text"), null],
      ["Comments", `${i} comments`, text("quantity", i, "comments"), null],
    ].map(([label, value, typed, url]) => ({
      label: label as string,
      labelSource: "generated" as const,
      text: value as string,
      value: typed as ReturnType<typeof text>,
      url: url as string | null,
    }));
    r.text = r.fields.map((f) => f.text).join(" | ");
  });
  return result;
}
test("compacts empty text values and skips a repeated dataset header before selection", async () => {
  const hn = stories(30);
  const before = hn.hits.slice(1).reduce((n, h) => n + Buffer.byteLength(JSON.stringify(h)), 0);
  const { pack } = await run(hn);
  expect(pack.records.some((r) => r.reference.unit === "block")).toBe(false);
  expect(pack.excluded[0]?.duplicates).toBe(1);
  // Numeric inferences and every displayed value survive; empty text values do not.
  const first = pack.records[0];
  const original = hn.hits.find((h) => h.order === first?.order);
  expect(first?.fields.map((f) => f.text)).toEqual(original?.fields.map((f) => f.text));
  expect(first?.fields[3]?.value).toEqual(original?.fields[3]?.value);
  expect(first?.fields[3]?.value?.unit).toBe("points");
  expect(first?.fields[1]?.value).toBeNull();
  const after = pack.records.reduce((n, r) => n + Buffer.byteLength(JSON.stringify(r)), 0);
  // Four empty text values cost about 100 bytes each.
  expect(after / pack.records.length).toBeLessThan(before / 30 - 300);
  expect(pack.records.length).toBeGreaterThanOrEqual(4);
  expect(pack.estimatedTokens).toBeLessThanOrEqual(12000);
});
test("keeps a header whose members did not match", async () => {
  const hn = stories(2);
  hn.hits.splice(1);
  const { pack } = await run(hn);
  expect(pack.records.map((r) => r.kind)).toEqual(["dataset"]);
});

test("a workspace source without matches keeps leading content and an honest no-match flag", async () => {
  const a = source("tab_aaaaaa", 20, 50),
    b = source("tab_bbbbbb", 6, 50);
  const matches = { ...b, hits: [] };
  const leads = new Map(
    [a, b].map((x) => [
      x.source.key.tabId,
      { ...x, hits: x.hits.map((h) => ({ ...h, lexical: 0, headingMatches: 0 })) },
    ]),
  );
  const outline = async (key: SearchResult["source"]["key"], limit: number) => {
    expect([10, 12]).toContain(limit);
    const found = leads.get(key.tabId) as SearchResult;
    return { ...found, hits: found.hits.slice(0, limit) };
  };
  const { pack } = await engine.assembleContext(
    request(a, b),
    async (key) => (key.tabId === a.source.key.tabId ? a : matches),
    () => true,
    outline,
  );
  const fromB = pack.records.filter((r) => r.reference.tabId === "tab_bbbbbb");
  expect(fromB.length).toBeGreaterThan(0);
  expect(fromB.every((r) => r.lexical === 0)).toBe(true);
  expect(pack.limitations).toContain("no-match");
  expect(pack.estimatedTokens).toBeLessThanOrEqual(24000);
  // A single tab without matches keeps its introduction and reports the gap honestly.
  const single = await engine.assembleContext(
    request(b),
    async () => matches,
    () => true,
    outline,
  );
  expect(single.pack.records.length).toBeGreaterThan(0);
  expect(single.pack.records.every((r) => r.lexical === 0)).toBe(true);
  expect(single.pack.limitations).toEqual(
    expect.arrayContaining(["no-match", "requirement-unmatched"]),
  );
  // An outline from a different snapshot fails closed.
  await expect(
    engine.assembleContext(
      request(a, b),
      async (key) => (key.tabId === a.source.key.tabId ? a : matches),
      () => true,
      async () => a,
    ),
  ).rejects.toThrow(/changed/);
});

// An article: an introduction, many near-identical paragraphs in one section that match the
// subject, one paragraph per requirement in other sections, and captioned images.
function article() {
  const base = source("tab_article", 40, 10);
  const sections = ["Overview", "Stages", "Location", "Importance"];
  const hits = base.hits.map((h, order) => {
    const section = order < 2 ? [] : order < 30 ? ["Overview"] : [sections[1 + (order % 3)] ?? ""];
    const text =
      order < 2
        ? order === 0
          ? "From the encyclopedia."
          : `Introduction: the subject is a process that many organisms use, described here in enough words to explain what it is and why a reader should care ${order}.`
        : order < 30
          ? `subject subject subject repeated detail ${order} ${"x".repeat(600)}`
          : section[0] === "Stages"
            ? `The stages of the subject are two ${order}.`
            : section[0] === "Location"
              ? `It happens in the cell organelle ${order}.`
              : `It matters for life on earth ${order}.`;
    return { ...h, text, headings: section };
  });
  const image = (order: number, section: string) => ({
    ...(hits[0] as (typeof hits)[number]),
    reference: {
      ...(hits[0] as (typeof hits)[number]).reference,
      evidenceId: `ev_${String(900 + order).padStart(16, "0")}`,
      blockId: `ev_${String(900 + order).padStart(16, "0")}`,
      logicalId: `lg_${String(900 + order).padStart(16, "0")}`,
    },
    kind: "image" as const,
    order: 100 + order,
    text: `Diagram ${order}`,
    headings: [section],
    lexical: 0,
    media: {
      src: `https://upload.example.org/${order}.png`,
      width: 300,
      height: 200,
      naturalWidth: 600,
      naturalHeight: 400,
      alt: null,
      caption: `Diagram ${order}`,
      href: null,
      credit: null,
    },
  });
  const all = { ...base, hits };
  const retrieve = async (_: SnapshotKey, query: string) => {
    const terms = query.toLowerCase().split(/\s+/);
    const found = hits
      .filter((h) => terms.some((t) => t.length > 2 && h.text.toLowerCase().includes(t)))
      .map((h) => ({ ...h, lexical: h.text.split("subject").length * 10 }));
    return { ...all, hits: found };
  };
  const outline = async (_: SnapshotKey, limit: number) => ({
    ...all,
    hits: hits.slice(0, limit).map((h) => ({ ...h, lexical: 0 })),
  });
  const structure = async () => ({
    ...all,
    hits: [image(1, "Stages"), image(2, "Location"), image(3, "Unrelated")],
  });
  return { all, retrieve, outline, structure };
}

test("seeks evidence for every objective requirement, the introduction and source media", async () => {
  const { all, retrieve, outline, structure } = article();
  const { pack } = await engine.assembleContext(
    {
      objective:
        "Learn how the subject works: its stages, where it happens in the cell, and why it matters for life on Earth.",
      sources: [all.source.key],
    },
    retrieve,
    () => true,
    outline,
    structure,
  );
  expect(pack.requirements?.map((r) => r.text)).toEqual([
    "Learn how the subject works",
    "its stages",
    "where it happens in the cell",
    "why it matters for life on Earth",
  ]);
  expect(pack.requirements?.every((r) => r.matched > 0)).toBe(true);
  expect(pack.limitations).not.toContain("requirement-unmatched");
  const texts = pack.records.map((r) => r.text);
  // The substantive introduction is kept even when a short tagline leads the page.
  expect(texts.some((t) => t.startsWith("Introduction: the subject"))).toBe(true);
  expect(texts.some((t) => t.includes("stages"))).toBe(true);
  expect(texts.some((t) => t.includes("cell"))).toBe(true);
  expect(texts.some((t) => t.includes("earth"))).toBe(true);
  expect(pack.records.filter((r) => r.kind === "image").length).toBeGreaterThanOrEqual(2);
  // Repeated paragraphs from one section cannot consume the budget.
  expect(pack.records.filter((r) => r.headings[0] === "Overview").length).toBeLessThanOrEqual(4);
  expect(pack.estimatedTokens).toBe(modelCost(pack));
  expect(pack.estimatedTokens).toBeLessThanOrEqual(12000);
  // Document order is restored.
  const orders = pack.records.map((r) => r.order);
  expect(orders).toEqual([...orders].sort((x, y) => x - y));
});

test("reports a requirement the evidence cannot support", async () => {
  const { all, retrieve, outline, structure } = article();
  const { pack } = await engine.assembleContext(
    { objective: "its stages, and its price history", sources: [all.source.key] },
    retrieve,
    () => true,
    outline,
    structure,
  );
  expect(pack.requirements?.find((r) => r.text === "its price history")?.matched).toBe(0);
  expect(pack.limitations).toContain("requirement-unmatched");
});

test("the model never sees media addresses or durable references", async () => {
  const { all, retrieve, outline, structure } = article();
  const { pack } = await engine.assembleContext(
    { objective: "its stages", sources: [all.source.key] },
    retrieve,
    () => true,
    outline,
    structure,
  );
  const { modelView } = await import("@morph/contracts");
  const view = JSON.stringify(modelView(pack));
  expect(view).not.toContain("upload.example.org");
  expect(view).not.toContain("ev_");
  expect(view).not.toContain(all.source.key.snapshotId);
});
