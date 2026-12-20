import { type Evidence, type GraphBlock, type SnapshotKey, sameSnapshot } from "@morph/contracts";
import type { PageGraphBody } from "./build.js";
import { sourceReference } from "./reference.js";
import { isInstructionLike } from "./text.js";

function blockText(block: GraphBlock): string {
  switch (block.kind) {
    case "list":
      return block.items.map((item) => [item.term, item.text].filter(Boolean).join(" ")).join("\n");
    case "image":
      return [block.alt, block.caption].filter(Boolean).join(" ");
    case "dataset":
      return block.fields.map((field) => field.label).join(" | ");
    case "table":
      return [block.caption, ...block.columns.map((c) => c.label)].filter(Boolean).join(" | ");
    default:
      return block.text;
  }
}

/** A linear walk. Restrict the existing citation resolver to one host and one child to
 * avoid scanning the entire graph again per record. History keeps its original capture. */
export function* projectEvidence(graph: PageGraphBody, key: SnapshotKey): Generator<Evidence> {
  if (!sameSnapshot(key, { ...key, ...graph.source, captureId: graph.captureId }))
    throw new Error("Capture identity mismatch");
  const sections = new Map(graph.sections.map((section) => [section.id, section]));
  let order = 0;
  for (const block of graph.blocks) {
    const headings: string[] = [];
    let sectionId = block.sectionId;
    while (sectionId) {
      const section = sections.get(sectionId);
      if (!section || headings.length >= 6) throw new Error("Invalid section path");
      headings.unshift(section.title);
      sectionId = section.parentId;
    }
    const project = (
      host: GraphBlock,
      unit: Pick<
        GraphBlock,
        "id" | "lastSeenRevision" | "identityConfidence" | "previousEvidenceId"
      >,
      text: string,
      fields: Evidence["fields"],
      table?: Evidence["table"],
    ): Evidence => {
      const ref = sourceReference({ ...graph, blocks: [host], historicalEvidence: [] }, unit.id);
      if (!ref || ref.presence === "removed" || unit.lastSeenRevision > key.captureRevision)
        throw new Error("Invalid evidence");
      return {
        ...(table ? { table } : {}),
        reference: { ...ref, sessionId: key.sessionId, snapshotId: key.snapshotId },
        previousEvidenceId: unit.previousEvidenceId,
        lastSeenRevision: unit.lastSeenRevision,
        confidence: unit.identityConfidence,
        kind: block.kind,
        region: block.region,
        order: order++,
        headings,
        text,
        fields,
        instructionLike:
          block.instructionLike ||
          isInstructionLike(text) ||
          headings.some(isInstructionLike) ||
          fields.some((f) => isInstructionLike(f.label ?? "")) ||
          isInstructionLike(table?.caption ?? "") ||
          isInstructionLike(table?.rowLabel ?? ""),
      };
    };
    const evidence = project(block, block, blockText(block), []);
    // Image evidence keeps its verified https source and metadata for the media registry.
    if (block.kind === "image" && block.src?.startsWith("https://"))
      evidence.media = {
        src: block.src,
        width: block.width,
        height: block.height,
        naturalWidth: block.naturalWidth ?? 0,
        naturalHeight: block.naturalHeight ?? 0,
        alt: block.alt,
        caption: block.caption,
        href: block.href ?? null,
        credit: block.credit ?? null,
      };
    yield evidence;
    if (block.kind === "table") {
      for (const row of block.rows) {
        const fields = row.cells.map((c) => {
          const columns = block.columns
            .slice(c.column, c.column + c.colspan)
            .map((col) => col.label);
          return {
            columns,
            label: columns.filter(Boolean).join(" | ") || null,
            labelSource: "markup" as const,
            text: c.text,
            value: c.value,
            url: c.links[0]?.url ?? null,
          };
        });
        yield project(
          { ...block, rows: [row] },
          row,
          row.cells.map((c) => c.text).join(" | "),
          fields,
          { caption: block.caption, rowLabel: row.label },
        );
      }
    } else if (block.kind === "dataset") {
      for (const record of block.records) {
        const fields = block.fields.map((f, i) => {
          const v = record.values[i];
          return {
            label: f.label,
            labelSource: f.labelSource,
            text: v?.text ?? null,
            value: v?.value ?? null,
            url: v?.url ?? null,
          };
        });
        const evidence = project(
          { ...block, records: [record] },
          record,
          fields.map((f) => f.text).join(" | "),
          fields,
        );
        // A record's own image (product photo, poster) stays bound to that record (P14F).
        const image = block.fields.findIndex(
          (f, i) => f.role === "image" && record.values[i]?.url?.startsWith("https://"),
        );
        const value = image >= 0 ? record.values[image] : null;
        if (value?.url)
          evidence.media = {
            src: value.url,
            width: 0,
            height: 0,
            naturalWidth: 0,
            naturalHeight: 0,
            alt: value.text || null,
            caption: record.title ?? null,
            href: record.url ?? null,
            credit: null,
          };
        yield evidence;
      }
    }
  }
}
