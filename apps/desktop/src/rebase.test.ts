import { expect, test } from "vitest";
import { fixture } from "../../../packages/ai-orchestrator/test/fixture.js";
import { rebaseRecords } from "./rebase.js";

test("records rebase only onto one materially identical counterpart (P14G)", async () => {
  const { pack } = await fixture("Orchid flowers", 1, "flowers", 2);
  const key = pack.sources[0]?.key;
  if (!key) throw new Error("Missing source");
  const next = { ...key, snapshotId: crypto.randomUUID(), captureRevision: 2 };
  const moved = pack.records.map((r, i) => ({
    ...r,
    order: r.order + 10,
    reference: { ...r.reference, ...next, evidenceId: `ev_${String(i + 7).repeat(16)}` },
  }));
  // Same passages at new positions in a newer capture: carried, with current references.
  const carried = rebaseRecords(pack.records, moved, next);
  expect(carried?.map((r) => r.reference.captureRevision)).toEqual([2, 2]);
  expect(carried?.map((r) => r.rank)).toEqual(pack.records.map((r) => r.rank));
  // Any change to a passage, a duplicate identity, or a capture of another snapshot is refused.
  const [first, second] = moved;
  if (!first || !second) throw new Error("Missing records");
  expect(rebaseRecords(pack.records, [{ ...first, text: "Changed" }, second], next)).toBeNull();
  expect(rebaseRecords(pack.records, [first, first, second], next)).toBeNull();
  expect(rebaseRecords(pack.records, [first], next)).toBeNull();
  expect(rebaseRecords(pack.records, moved, { ...next, captureRevision: 3 })).toBeNull();
});

test("a plain text value equals the null that context assembly stores (P14G)", async () => {
  const { pack } = await fixture("Orchid flowers", 1, "flowers", 0, 2);
  const key = pack.sources[0]?.key;
  if (!key) throw new Error("Missing source");
  const next = { ...key, snapshotId: crypto.randomUUID(), captureRevision: 2 };
  const text = { type: "text" as const, number: null, numberMax: null, unit: null };
  const extra = { currency: null, date: null, flag: null, qualifier: null };
  const projected = pack.records.map((r) => ({
    ...r,
    reference: { ...r.reference, ...next },
    fields: r.fields.map((f) => (f.value ? f : { ...f, value: { ...text, ...extra } })),
  }));
  expect(pack.records.some((r) => r.fields.some((f) => f.value === null))).toBe(true);
  const carried = rebaseRecords(pack.records, projected, next);
  expect(carried).not.toBeNull();
  // The assembled content is kept as it was; only the reference is the newer capture's.
  expect(carried?.map((r) => r.fields)).toEqual(pack.records.map((r) => r.fields));
  // A typed value that differs is a material change.
  const priced = projected.map((r) => ({
    ...r,
    fields: r.fields.map((f) =>
      f.value?.type === "currency" ? { ...f, value: { ...f.value, number: 99 } } : f,
    ),
  }));
  if (priced.some((r, i) => JSON.stringify(r.fields) !== JSON.stringify(projected[i]?.fields)))
    expect(rebaseRecords(pack.records, priced, next)).toBeNull();
});
