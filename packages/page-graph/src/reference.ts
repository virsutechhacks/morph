import type { EvidenceId, PageGraph, SourceReference } from "@morph/contracts";
import type { PageGraphBody } from "./build.js";
import { hash64 } from "./text.js";
import { parseUrl } from "./url.js";

/**
 * Resolves an evidence id to a citation: the page, document instance and capture it came from,
 * its anchor, and its own verified link target. Returns null for ids this graph never issued,
 * so a reference can never point at content that was not captured.
 */
export function sourceReference(
  graph: PageGraph | PageGraphBody,
  evidenceId: EvidenceId,
): SourceReference | null {
  for (const block of graph.blocks) {
    let unit: SourceReference["unit"] | null = null;
    let target: string | null = null;
    let quote = block.anchor.quote;
    if (block.id === evidenceId) unit = "block";
    else if (block.kind === "table") {
      const row = block.rows.find((candidate) => candidate.id === evidenceId);
      if (row) {
        unit = "table-row";
        quote = row.cells
          .map((cell) => cell.text)
          .join(" ")
          .slice(0, 160);
      }
    } else if (block.kind === "dataset") {
      const record = block.records.find((candidate) => candidate.id === evidenceId);
      if (record) {
        unit = "record";
        target = record.url;
        quote = (record.title ?? record.values.find((value) => value?.text)?.text ?? "").slice(
          0,
          160,
        );
      }
    }
    if (!unit) continue;
    const { source } = graph;
    const locator = parseUrl(source.url);
    if (locator && block.anchor.fragment) locator.hash = block.anchor.fragment;
    return {
      id: `src_${hash64(`${graph.captureId}\n${evidenceId}`)}`,
      evidenceId,
      blockId: block.id,
      unit,
      captureId: graph.captureId,
      tabId: source.tabId,
      pageInstanceId: source.pageInstanceId,
      captureRevision: source.captureRevision,
      capturedAt: source.capturedAt,
      url: source.url,
      locator: locator?.href ?? source.url,
      anchor: { fragment: block.anchor.fragment, quote },
      target,
    };
  }
  return null;
}
