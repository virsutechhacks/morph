import type { EvidenceId, PageGraph, SourceReference } from "@morph/contracts";
import type { PageGraphBody } from "./build.js";
import { hash64 } from "./text.js";
import { parseUrl } from "./url.js";

/**
 * Resolves an evidence id (active, previously-observed, or superseded in `historicalEvidence`)
 * to a durable-ready citation: the page, document instance, navigation epoch, capture batch,
 * logical entity, evidence version, content hash, anchor, and verified link target.
 * Returns null for ids this graph never issued, so a reference can never point at uncaptured data.
 */
export function sourceReference(
  graph: PageGraph | PageGraphBody,
  evidenceId: EvidenceId,
): SourceReference | null {
  const { source } = graph;
  for (const block of graph.blocks) {
    let unit: SourceReference["unit"] | null = null;
    let target: string | null = null;
    let quote = block.anchor.quote;
    let logicalId = block.logicalId;
    let evidenceVersion = block.evidenceVersion;
    let contentHash = block.contentHash;
    let presence = block.presence;

    if (block.id === evidenceId) {
      unit = "block";
    } else if (block.kind === "table") {
      const row = block.rows.find((candidate) => candidate.id === evidenceId);
      if (row) {
        unit = "table-row";
        logicalId = row.logicalId;
        evidenceVersion = row.evidenceVersion;
        contentHash = row.contentHash;
        presence = row.presence;
        quote = row.cells
          .map((cell) => cell.text)
          .join(" ")
          .slice(0, 160);
      }
    } else if (block.kind === "dataset") {
      const record = block.records.find((candidate) => candidate.id === evidenceId);
      if (record) {
        unit = "record";
        logicalId = record.logicalId;
        evidenceVersion = record.evidenceVersion;
        contentHash = record.contentHash;
        presence = record.presence;
        target = record.url;
        quote = (record.title ?? record.values.find((value) => value?.text)?.text ?? "").slice(
          0,
          160,
        );
      }
    }
    if (!unit) continue;
    const locator = parseUrl(source.url);
    if (locator && block.anchor.fragment) locator.hash = block.anchor.fragment;
    return {
      id: `src_${hash64(`${graph.captureId}\n${evidenceId}`)}`,
      evidenceId,
      logicalId,
      evidenceVersion,
      contentHash,
      blockId: block.id,
      blockLogicalId: block.logicalId,
      unit,
      captureId: graph.captureId,
      tabId: source.tabId,
      pageInstanceId: source.pageInstanceId,
      navigationEpoch: source.navigationEpoch,
      captureRevision: source.captureRevision,
      capturedAt: source.capturedAt,
      url: source.url,
      canonicalUrl: source.canonicalUrl,
      locator: locator?.href ?? source.url,
      anchor: { fragment: block.anchor.fragment, quote },
      target,
      presence,
    };
  }

  // Also resolve superseded or removed evidence retained in `historicalEvidence`.
  const hist = graph.historicalEvidence.find((entry) => entry.evidenceId === evidenceId);
  if (hist) {
    const hostBlock = graph.blocks.find((b) => b.logicalId === hist.blockLogicalId);
    const locator = parseUrl(source.url);
    if (locator && hostBlock?.anchor.fragment) locator.hash = hostBlock.anchor.fragment;
    return {
      id: `src_${hash64(`${hist.captureId}\n${hist.evidenceId}`)}`,
      evidenceId: hist.evidenceId,
      logicalId: hist.logicalId,
      evidenceVersion: hist.evidenceVersion,
      contentHash: hist.contentHash,
      blockId: hostBlock?.id ?? hist.evidenceId,
      blockLogicalId: hist.blockLogicalId,
      unit: hist.unit,
      captureId: hist.captureId,
      tabId: source.tabId,
      pageInstanceId: source.pageInstanceId,
      navigationEpoch: source.navigationEpoch,
      captureRevision: hist.lastSeenRevision,
      capturedAt: source.capturedAt,
      url: source.url,
      canonicalUrl: source.canonicalUrl,
      locator: locator?.href ?? source.url,
      anchor: { fragment: hostBlock?.anchor.fragment ?? null, quote: hist.quote },
      target: hist.url,
      presence: "removed",
    };
  }
  return null;
}
