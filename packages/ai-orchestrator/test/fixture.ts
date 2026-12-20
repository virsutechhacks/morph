import type {
  AnalysisInput,
  IntentDraft,
  RawCapture,
  SearchResult,
  SnapshotKey,
} from "@morph/contracts";
import { buildPageGraph, projectEvidence } from "@morph/page-graph";
import { assembleContext } from "../../context-engine/src/index.js";

export const draft: IntentDraft = {
  pageKind: "article",
  presentation: "overview",
  groups: [{ role: "topic", evidence: ["e1"] }],
  interactions: ["inspect-source"],
  relationships: [],
  uncertainty: [],
  unsupported: [],
};
/** The synthetic page behind fixture(); `extra` appends unrelated blocks (P14G rebase tests). */
export function rawFixture(
  text: string,
  rows: number,
  table = 0,
  images = 0,
  extra: { kind: "paragraph"; region: "main" | "complementary"; text: string }[] = [],
) {
  const cell = (text: string, header = false) => ({
    text,
    links: [],
    header,
    scope: null,
    colspan: 1,
    rowspan: 1,
  });
  const url = "https://example.org/flowers?view=plants";
  const raw: RawCapture = {
    version: 1,
    url,
    title: "Plants",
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
    blocks: [
      ...Array.from({ length: rows }, (_, n) => ({
        kind: "paragraph" as const,
        region: "main" as const,
        anchor: null,
        text: `${text} ${n}`,
        links: [],
      })),
      ...(table
        ? [
            {
              kind: "table" as const,
              region: "main" as const,
              anchor: null,
              caption: null,
              truncatedRows: 0,
              truncatedColumns: 0,
              rows: [
                { section: "head" as const, cells: [cell("Name", true), cell("Price", true)] },
                ...Array.from({ length: table }, (_, n) => ({
                  section: "body" as const,
                  cells: [cell(`${text} item ${n}`), cell(`$${n + 1}`)],
                })),
              ],
            },
          ]
        : []),
      ...(images
        ? Array.from({ length: images }, (_, n) => ({
            kind: "image" as const,
            region: "main" as const,
            anchor: null,
            src: `https://upload.example.org/figure-${n}.png`,
            alt: null,
            caption: `${text} figure ${n}`,
            width: 480,
            height: 320,
            naturalWidth: 960,
            naturalHeight: 640,
            href: null,
            credit: null,
          }))
        : []),
      ...extra.map((b) => ({ ...b, anchor: null, links: [] })),
    ],
    navigation: [],
    stats: {
      elements: rows,
      hidden: 0,
      controls: 0,
      editable: 0,
      sensitiveFields: 0,
      footnoteMarkers: 0,
      decorativeImages: 0,
    },
    unsupported: { frames: 0, canvas: 0, video: 0, audio: 0, embeds: 0, graphics: 0 },
    limits: [],
    timing: { extractMs: 1 },
  };
  return raw;
}
export async function fixture(
  text = "Orchid flowers",
  count = 1,
  objective = "flowers",
  rows = 2,
  table = 0,
  /** Synthetic captioned images appended to the last source (P14D media registry). */
  images = 0,
): Promise<AnalysisInput> {
  const sessionId = crypto.randomUUID();
  const search = Array.from({ length: count }, (_, index): SearchResult => {
    const key: SnapshotKey = {
      sessionId,
      snapshotId: crypto.randomUUID(),
      tabId: `tab_abcdef${index}`,
      pageInstanceId: 1,
      navigationEpoch: 0,
      captureRevision: 1,
      captureId: `cap_${"1".repeat(32)}`,
    };
    const capturedAt = "2026-12-19T00:00:00.000Z",
      url = "https://example.org/flowers?view=plants";
    const graph = buildPageGraph(rawFixture(text, rows, table, index === count - 1 ? images : 0), {
      source: { ...key, capturedAt, httpStatus: 200 },
      captureId: key.captureId,
    });
    const hits = [...projectEvidence(graph, key)].map((r) => ({
      ...r,
      lexical: 1,
      headingMatches: 0,
    }));
    return {
      limited: false,
      hits,
      source: {
        key,
        title: "Plants",
        url,
        capturedAt,
        pageType: "article",
        coverage: graph.coverage,
        retention: "session",
        units: hits.length,
        history: 0,
        truncatedHistory: 0,
      },
    };
  });
  const { pack } = await assembleContext(
    { objective, sources: search.map((r) => r.source.key) },
    async (key) => search.find((r) => r.source.key.tabId === key.tabId) as SearchResult,
    () => true,
  );
  return { pack, consent: true, generationId: crypto.randomUUID() };
}
