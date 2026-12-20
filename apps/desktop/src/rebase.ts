import type { DurableReference, Evidence, SnapshotKey } from "@morph/contracts";

/*
 * P14G: a new capture revision of the same document does not by itself make a Morph result stale.
 * Observed page activity (a banner, a lazy image, an unrelated widget) produces a new revision,
 * but the result is still correct when every passage it relies on is materially unchanged. The
 * comparison is by logical evidence identity and content; positions, capture ids and anchors may
 * move. Any difference, removal or ambiguity keeps the result stale.
 */

/** The same evidence unit across captures of one document (C28 logical identity). */
export function unitIdentity(reference: DurableReference) {
  return `${reference.unit}\u0000${reference.blockLogicalId}\u0000${reference.logicalId}`;
}

/**
 * A plain text value says nothing beyond the field's text; context assembly stores it as null.
 * Any typed value (number, currency, date, flag...) is compared in full.
 */
function typed(value: Evidence["fields"][number]["value"]) {
  if (!value) return null;
  const { type, ...rest } = value;
  return type === "text" && Object.values(rest).every((v) => v === null) ? null : value;
}
/** Everything a reader or an action relies on, excluding capture bookkeeping and position. */
function material(evidence: Evidence) {
  const r = evidence.reference;
  return JSON.stringify([
    evidence.kind,
    evidence.region,
    evidence.text,
    evidence.headings,
    evidence.fields.map((f) => [f.label, f.text, typed(f.value), f.url, f.columns ?? null]),
    evidence.table ?? null,
    evidence.media
      ? [
          evidence.media.src,
          evidence.media.alt,
          evidence.media.caption,
          evidence.media.href,
          evidence.media.credit,
        ]
      : null,
    evidence.instructionLike,
    r.contentHash,
    r.presence,
    r.target,
    r.url,
    r.tabId,
    r.pageInstanceId,
    r.navigationEpoch,
  ]);
}

/**
 * Maps each record onto its counterpart in a newer capture of the same document. Returns null
 * unless every record has exactly one counterpart with identical material content. Extra fields
 * of the records (rank, score and similar) are kept; the evidence itself comes from the newer
 * capture, so references, anchors and versions are current.
 */
export function rebaseRecords<T extends Evidence>(
  records: readonly T[],
  fresh: Iterable<Evidence>,
  next: SnapshotKey,
): T[] | null {
  const byUnit = new Map<string, Evidence | null>();
  for (const evidence of fresh) {
    const id = unitIdentity(evidence.reference);
    // Two units claiming one identity is ambiguous: never pick one.
    byUnit.set(id, byUnit.has(id) ? null : evidence);
  }
  const rebased: T[] = [];
  for (const record of records) {
    const counterpart = byUnit.get(unitIdentity(record.reference));
    if (!counterpart || material(counterpart) !== material(record)) return null;
    const ref = counterpart.reference;
    if (
      ref.sessionId !== next.sessionId ||
      ref.snapshotId !== next.snapshotId ||
      ref.captureId !== next.captureId ||
      ref.captureRevision !== next.captureRevision
    )
      return null;
    // The content is proven identical: keep it as assembled, and take only the newer capture's
    // bookkeeping (reference, position and lineage).
    rebased.push({
      ...record,
      reference: ref,
      order: counterpart.order,
      previousEvidenceId: counterpart.previousEvidenceId,
      lastSeenRevision: counterpart.lastSeenRevision,
      confidence: counterpart.confidence,
    });
  }
  return rebased;
}
