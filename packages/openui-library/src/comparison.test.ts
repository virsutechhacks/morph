import type { Item } from "@morph/action-engine";
import { describe, expect, test } from "vitest";
import { alignComparison, collectionCount, normalizeLabel } from "./comparison.js";

// Regression fixtures for the comparison correction (54c5dff, verified under AD-47). Items carry
// their source number in the test; in the renderer it comes from the pinned snapshot.
const item = (alias: string, source: number, label: string, text = `${label} text`) =>
  ({ alias, label, text, record: { source }, value: null, target: null }) as unknown as Item;
const sourceOf = (i: Item) => (i.record as unknown as { source: number }).source;

describe("comparison alignment", () => {
  test("differently named attributes are not treated as missing and stay separate", () => {
    const { aligned, separate } = alignComparison(
      [
        item("e1", 1, "Main process"),
        item("e2", 1, "Renderer process"),
        item("e3", 2, "Core process"),
        item("e4", 2, "WebView process"),
      ],
      sourceOf,
    );
    expect(aligned).toEqual([]);
    expect(separate.get(1)?.map((i) => i.alias)).toEqual(["e1", "e2"]);
    expect(separate.get(2)?.map((i) => i.alias)).toEqual(["e3", "e4"]);
  });

  test("identical labels align across sources after case and whitespace normalization", () => {
    const { aligned, separate } = alignComparison(
      [
        item("e1", 1, "Process  model"),
        item("e2", 2, "process model"),
        item("e3", 1, "Inter-process communication"),
        item("e4", 2, "Security"),
      ],
      sourceOf,
    );
    expect(aligned).toHaveLength(1);
    expect(aligned[0]?.label).toBe("Process  model");
    expect([...(aligned[0]?.cells.keys() ?? [])]).toEqual([1, 2]);
    expect(separate.get(1)?.map((i) => i.alias)).toEqual(["e3"]);
    expect(separate.get(2)?.map((i) => i.alias)).toEqual(["e4"]);
  });

  test("a shared row reports absence only for the source that lacks it", () => {
    const { aligned } = alignComparison(
      [item("e1", 1, "License"), item("e2", 2, "License"), item("e3", 1, "Release")],
      sourceOf,
    );
    const row = aligned[0];
    // Three columns: source 3 cites nothing on this row, so its cell is empty (shown as missing).
    expect(row?.cells.has(1)).toBe(true);
    expect(row?.cells.has(2)).toBe(true);
    expect(row?.cells.has(3)).toBe(false);
  });

  test("never creates values: every cell is a cited item with its own alias and source", () => {
    const input = [
      item("e1", 1, "Size", "12 MB"),
      item("e2", 2, "Size", "3 MB"),
      item("e3", 2, "Size", "Varies by platform"),
    ];
    const { aligned, separate } = alignComparison(input, sourceOf);
    const cells = aligned.flatMap((r) => [...r.cells.values()].flat());
    expect(cells).toEqual(input);
    expect(separate.size).toBe(0);
    expect(cells.map((c) => [c.alias, sourceOf(c), c.text])).toEqual([
      ["e1", 1, "12 MB"],
      ["e2", 2, "3 MB"],
      ["e3", 2, "Varies by platform"],
    ]);
  });

  test("synonyms are not equivalence", () => {
    expect(normalizeLabel("Bundle size")).not.toBe(normalizeLabel("Binary size"));
    expect(normalizeLabel(" Ｓｉｚｅ ")).toBe("size");
  });

  test("evidence without a source cannot enter a comparison", () => {
    expect(() => alignComparison([item("e1", 0, "Size")], sourceOf)).toThrow();
  });
});

describe("collection counts", () => {
  test("separate shown, held and sent records", () => {
    expect(collectionCount({ shown: 30, held: 30, sent: 4, limited: false })).toBe(
      "30 captured records · 4 sent to the model",
    );
    expect(collectionCount({ shown: 7, held: 30, sent: 4, limited: false })).toBe(
      "Showing 7 of 30 captured records · 4 sent to the model",
    );
    expect(collectionCount({ shown: 100, held: 100, sent: 3, limited: true })).toBe(
      "100 captured records · 3 sent to the model · more were captured; the first 100 are shown",
    );
  });
});
