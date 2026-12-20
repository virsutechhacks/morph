import type { Evidence, LocalCollection } from "@morph/contracts";
import { describe, expect, test } from "vitest";
import {
  additiveColumn,
  collectionScope,
  collectionStat,
  column,
  formatValue,
  rankItems,
} from "./statistics.js";

const quantity = (n: number, unit: string, type = "quantity") => ({
  type,
  number: n,
  numberMax: null,
  unit,
  currency: null,
  date: null,
  flag: null,
  qualifier: null,
});
// Thirty captured stories, as on the Hacker News front page in the P14F run. The four that were
// sampled for the model scored 222, 11, 45 and 255; the page's highest is 611, at rank 27.
const scores = Array.from({ length: 30 }, (_, i) => (i === 26 ? 611 : (i * 37) % 300));
const record = (i: number) =>
  ({
    kind: "dataset",
    text: `Story ${i + 1} | ${scores[i]} points`,
    confidence: "strong",
    reference: { presence: "present", target: null, evidenceId: `ev_${i}`, blockId: "ev_list" },
    fields: [
      { label: "Rank", text: `${i + 1}.`, value: quantity(i + 1, "", "number") },
      { label: "Title", text: `Story ${i + 1}`, value: null },
      { label: "Score", text: `${scores[i]} points`, value: quantity(scores[i] ?? 0, "points") },
    ],
  }) as unknown as Evidence;
const stories = {
  alias: "c1",
  host: "ev_list",
  records: Array.from({ length: 30 }, (_, i) => record(i)),
  limited: false,
} as unknown as LocalCollection;

describe("collection statistics (P14F corrections)", () => {
  const score = column(stories, "Score", 2);
  test("the maximum is computed over every captured record, not the sample", () => {
    const max = collectionStat(score, "max");
    expect(max?.value).toBe(611);
    expect(max?.holder?.alias).toBe("c1:27");
    expect(max?.counted).toBe(30);
    expect(collectionStat(score, "min")?.value).toBe(0);
    expect(collectionStat(score, "count")?.value).toBe(30);
    const total = scores.reduce((a, b) => a + b, 0);
    expect(collectionStat(score, "total")?.value).toBe(total);
    expect(collectionStat(score, "average")?.value).toBeCloseTo(total / 30);
  });
  test("ranks are ordered, never summed or averaged", () => {
    const rank = column(stories, "Rank", 0);
    expect(additiveColumn(rank)).toBe(false);
    expect(collectionStat(rank, "total")).toBeNull();
    expect(collectionStat(rank, "average")).toBeNull();
    expect(collectionStat(rank, "max")?.value).toBe(30);
  });
  test("ranking orders the whole collection, ties in page order", () => {
    const top = rankItems(score, "highest", 3);
    expect(top.map((t) => t.number)).toEqual([611, 296, 292]);
    expect(top[0]?.item.alias).toBe("c1:27");
    expect(rankItems(score, "lowest", 1)[0]?.number).toBe(0);
  });
  test("values are formatted with their unit", () => {
    expect(formatValue(611, { unit: "points", currency: null, type: "quantity" })).toBe(
      "611 points",
    );
    expect(formatValue(1249, { unit: null, currency: "USD", type: "currency" })).toBe("$1,249.00");
  });
});

describe("collection scope", () => {
  test("distinguishes complete, partial, sampled and filtered records", () => {
    expect(collectionScope({ shown: 30, held: 30, limited: false, partialPage: false })).toEqual({
      kind: "complete",
      text: "All 30 records on the page.",
    });
    expect(collectionScope({ shown: 4, held: 30, limited: false, partialPage: false })).toEqual({
      kind: "sample",
      text: "A sample of 4 of the 30 records Morph read.",
    });
    expect(collectionScope({ shown: 100, held: 100, limited: true, partialPage: false }).kind).toBe(
      "partial",
    );
    expect(collectionScope({ shown: 4, held: 30, limited: false, partialPage: true }).text).toBe(
      "A sample of 4 of the 30 records Morph read. The page has more than Morph read.",
    );
    expect(
      collectionScope({ shown: 7, held: 30, limited: false, partialPage: false, filtered: true })
        .kind,
    ).toBe("filtered");
  });
});
