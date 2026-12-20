import type { Item } from "@morph/action-engine";
import { describe, expect, test } from "vitest";
import {
  type Alignment,
  alignComparison,
  collectionCount,
  normalizeLabel,
  sourceName,
  terms,
} from "./comparison.js";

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

// The AD-49 correction: validated plan pairings feed row alignment only when the evidence agrees.
// Labels are the real Electron and Tauri process-model headings, the text paraphrases each section,
// and the pairs are the ones the AD-48 plan proposed (e1-e7, e3-e12, e5-e8).
const electronTauri = [
  item(
    "e1",
    1,
    "The multi-process model",
    "Electron apps control two kinds of process, main and renderer, like the multi-process architecture of a web browser.",
  ),
  item(
    "e2",
    1,
    "The main process",
    "The main process runs in Node and creates windows for the application.",
  ),
  item(
    "e3",
    1,
    "The renderer process",
    "Each browser window gets its own renderer process that renders web content.",
  ),
  item(
    "e4",
    1,
    "The renderer process",
    "A renderer process has no direct access to Node modules by default.",
  ),
  item(
    "e5",
    1,
    "The renderer process",
    "Renderer interfaces reach native desktop features through preload scripts.",
  ),
  item(
    "e6",
    1,
    "The utility process",
    "Child processes can be started from the main process with the utility process API.",
  ),
  item(
    "e7",
    2,
    "The Core Process",
    "Each Tauri application has a core process that is the entry point with full operating system access.",
  ),
  item(
    "e8",
    2,
    "The Core Process",
    "The core orchestrates application windows, tray menus and notifications and routes inter-process messages.",
  ),
  item(
    "e9",
    2,
    "The Core Process",
    "The core process manages global state such as settings or database connections.",
  ),
  item(
    "e12",
    2,
    "The WebView Process",
    "The core does not render the interface itself; it starts WebView processes that use browser web libraries from the operating system.",
  ),
  item(
    "e13",
    2,
    "The WebView Process",
    "Most web development tools also work for Tauri applications.",
  ),
];
const plan = [
  { left: "e1", right: "e7" },
  { left: "e3", right: "e12" },
  { left: "e5", right: "e8" },
];
const placed = (a: Alignment) => [
  ...a.aligned.flatMap((r) => [...r.cells.values()].flat()),
  ...a.related.flatMap((r) => [...r.cells.values()]),
  ...[...a.separate.values()].flat(),
];

describe("comparison alignment from plan relationships (AD-49)", () => {
  test("Electron and Tauri: only the renderer and WebView pairing is corroborated", () => {
    const result = alignComparison(electronTauri, sourceOf, plan);
    expect(result.aligned).toEqual([]);
    expect(result.related).toHaveLength(1);
    const [row] = result.related;
    expect([...(row?.cells ?? new Map()).entries()].map(([n, i]) => [n, i.alias, i.label])).toEqual(
      [
        [1, "e3", "The renderer process"],
        [2, "e12", "The WebView Process"],
      ],
    );
    // "process" is in nearly every point, so it never corroborates; "web" is distinctive.
    // Shown as the evidence writes them, never as internal stems.
    expect(row?.terms).toEqual(["browser", "renderer", "web"]);
    expect(row?.terms).not.toContain("process");
    // The overview and the core process, and the renderer and core, share no distinctive term.
    expect(result.unmatched).toBe(2);
    expect(result.separate.get(1)?.map((i) => i.alias)).toEqual(["e1", "e2", "e4", "e5", "e6"]);
    expect(result.separate.get(2)?.map((i) => i.alias)).toEqual(["e7", "e8", "e9", "e13"]);
  });

  test("every cited point is placed exactly once with its original label and value", () => {
    const result = alignComparison(electronTauri, sourceOf, plan);
    const all = placed(result);
    expect(all).toHaveLength(electronTauri.length);
    expect(new Set(all)).toEqual(new Set(electronTauri));
  });

  test("a model proposal alone never aligns unrelated concepts", () => {
    const result = alignComparison(
      [
        item("e1", 1, "License", "MIT licensed."),
        item("e2", 2, "Release cadence", "Every six weeks."),
      ],
      sourceOf,
      [{ left: "e1", right: "e2" }],
    );
    expect(result.related).toEqual([]);
    expect(result.unmatched).toBe(1);
    expect(placed(result)).toHaveLength(2);
  });

  test("shared terms must touch a label, and common terms do not count", () => {
    const textOnly = alignComparison(
      [
        item("e1", 1, "Startup", "Uses a sandbox for isolation."),
        item("e2", 2, "Memory", "Each sandbox keeps isolation."),
      ],
      sourceOf,
      [{ left: "e1", right: "e2" }],
    );
    expect(textOnly.related).toEqual([]);
    const common = alignComparison(
      [
        item("e1", 1, "Process A", "process"),
        item("e2", 2, "Process B", "process"),
        item("e3", 1, "Process C", "process"),
        item("e4", 2, "Process D", "process"),
      ],
      sourceOf,
      [{ left: "e1", right: "e2" }],
    );
    expect(common.related).toEqual([]);
  });

  test("a grouping that gives one source two points is ambiguous and stays separate", () => {
    const result = alignComparison(
      [
        item("e1", 1, "Sandbox model", "Renderer sandbox."),
        item("e2", 1, "Sandbox flags", "Sandbox switches."),
        item("e3", 2, "Sandbox", "WebView sandbox."),
        item("e4", 2, "Updates", "Signed updates."),
        item("e5", 1, "Packaging", "Installers."),
        item("e6", 2, "Signing", "Code signing."),
        item("e7", 1, "Telemetry", "Crash reports."),
        item("e8", 2, "Licensing", "Dual licence."),
      ],
      sourceOf,
      [
        { left: "e1", right: "e3" },
        { left: "e2", right: "e3" },
      ],
    );
    expect(result.related).toEqual([]);
    expect(result.ambiguous).toBe(1);
    expect(placed(result)).toHaveLength(8);
  });

  test("same-source, uncited and already equivalent points are never paired", () => {
    const result = alignComparison(
      [
        item("e1", 1, "Security", "Sandboxed renderer."),
        item("e2", 2, "Security", "Sandboxed webview."),
        item("e3", 1, "Renderer sandbox", "Renderer sandbox details."),
        item("e4", 1, "Sandbox flags", "Renderer sandbox flags."),
      ],
      sourceOf,
      [
        { left: "e1", right: "e2" },
        { left: "e3", right: "e4" },
        { left: "e3", right: "e9" },
      ],
    );
    expect(result.aligned.map((r) => r.label)).toEqual(["Security"]);
    expect(result.related).toEqual([]);
    expect(result.unmatched).toBe(1);
    expect(placed(result)).toHaveLength(4);
  });

  test("field aliases pair through their record, and three sources keep unpaired cells empty", () => {
    const result = alignComparison(
      [
        item("e1.0", 1, "Renderer isolation", "Context isolation for renderers."),
        item("e2", 2, "WebView isolation", "Isolation pattern for webviews."),
        item("e3", 3, "Plugins", "Plugin system."),
        item("e4", 3, "Updates", "Updater."),
      ],
      sourceOf,
      [{ left: "e1", right: "e2" }],
    );
    expect(result.related).toHaveLength(1);
    expect([...(result.related[0]?.cells.keys() ?? [])]).toEqual([1, 2]);
    expect(result.related[0]?.cells.has(3)).toBe(false);
  });

  test("terms split camel case, drop stop words and agree across suffixes", () => {
    expect([...terms("The WebView renderers")]).toEqual(["web", "view", "rend"]);
    expect(terms("render")).toEqual(terms("rendering"));
    expect(terms("processes")).toEqual(terms("process"));
  });
});

describe("collection counts", () => {
  test("separate shown, held and sent records", () => {
    expect(collectionCount({ shown: 30, held: 30, limited: false })).toBe("Showing all 30 items");
    expect(collectionCount({ shown: 7, held: 30, limited: false })).toBe("Showing 7 of 30 items");
    expect(collectionCount({ shown: 100, held: 100, limited: true })).toBe(
      "Showing all 100 items · the page has more; Morph read the first 100",
    );
  });
});

test("comparison sources are named by their page titles, so two pages of one site differ (P14H)", () => {
  const sources = [
    { title: "Pluto - Wikipedia", host: "en.wikipedia.org" },
    { title: "Eris (dwarf planet) - Wikipedia", host: "en.wikipedia.org" },
    { title: "", host: "example.org" },
  ];
  expect(sourceName(sources, 1)).toBe("Pluto");
  expect(sourceName(sources, 2)).toBe("Eris (dwarf planet)");
  expect(sourceName(sources, 3)).toBe("example.org");
  expect(sourceName(sources, 4)).toBe("source");
  // A middle dot is part of a title, and shortening never makes two sources look alike.
  const runtimes = [
    { title: "Process Model · Runtime A", host: "127.0.0.1" },
    { title: "Process Model · Runtime B", host: "127.0.0.1" },
  ];
  expect(sourceName(runtimes, 1)).toBe("Process Model · Runtime A");
  const same = [
    { title: "Guide - Site A", host: "a.example" },
    { title: "Guide - Site B", host: "b.example" },
  ];
  expect(sourceName(same, 1)).toBe("Guide - Site A");
});
