import { morphCommandSchema } from "@morph/contracts";
import { expect, test } from "vitest";
import { fixture } from "../../ai-orchestrator/test/fixture.js";
import { destination, initialQuery, numeric, queryItems, resolveItem } from "./index.js";

test("resolve only exact evidence, never a caller's URL or unsupported action", async () => {
  const { pack, generationId } = await fixture();
  const item = resolveItem(pack.records, "e1");
  const command = {
    type: "open",
    generationId,
    alias: "e1",
    eventId: crypto.randomUUID(),
    destination: "source",
    tabId: item.record.reference.tabId,
    captureRevision: 1,
    pageInstanceId: 1,
    navigationEpoch: 0,
  };
  expect(morphCommandSchema.safeParse(command).success).toBe(true);
  for (const extra of [
    { type: "submit" },
    { url: "https://example.org" },
    { alias: "e1.00" },
    { captureRevision: 0 },
  ])
    expect(morphCommandSchema.safeParse({ ...command, ...extra }).success).toBe(false);
  expect(destination(pack, "e1", "source")).toBe(item.record.reference.locator);
  for (const alias of ["e3", "e1.0", "e0", "e1.bad"])
    expect(() => resolveItem(pack.records, alias)).toThrow();
  for (const target of ["http://example.com", "javascript:void(0)", "https://user@example.org"]) {
    item.record.reference.target = target;
    expect(() => destination(pack, "e1", "target")).toThrow();
  }
  expect(() => numeric([item])).toThrow();
});
test("query search, selection, link filter and sort are local and leave the snapshot unchanged", async () => {
  const { pack } = await fixture();
  const rows = ["e1", "e2"].map((a) => resolveItem(pack.records, a));
  expect(queryItems(rows, { ...initialQuery, search: "FLOWERS 1" })).toEqual(rows.slice(1));
  expect(queryItems(rows, { ...initialQuery, filter: "links" })).toEqual([]);
  expect(queryItems(rows, { ...initialQuery, filter: "selected", selected: ["e1"] })).toEqual(
    rows.slice(0, 1),
  );
  expect(queryItems(rows, { ...initialQuery, sort: "descending" }).map((x) => x.alias)).toEqual([
    "e2",
    "e1",
  ]);
  expect(rows[0]?.alias).toBe("e1");
});
