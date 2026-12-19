import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CaptureOutcome, ContextPack } from "@morph/contracts";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { launch, snapshot } from "./helpers";

/**
 * P14D coverage probe. Opens real public articles in the running Electron browser and reports
 * what deterministic capture and context assembly keep for a learning objective: image blocks,
 * the introduction, section spread and per-requirement coverage. No Gateway request is possible
 * because nothing here calls analysis or generation. Only structural counts, section names and
 * positions of the public article are written to the local report, never full evidence text.
 * Opt-in: MORPH_PUBLIC_COMPAT=1.
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");
test.describe.configure({ mode: "serial" });

const targets = [
  [
    "photosynthesis",
    "https://en.wikipedia.org/wiki/Photosynthesis",
    "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.",
  ],
  [
    "pluto",
    "https://en.wikipedia.org/wiki/Pluto",
    "Understand Pluto: what it is made of, how it was discovered, and why it is no longer classed as a planet.",
  ],
] as const;

let app: ElectronApplication;
let page: Page;
const report: Record<string, unknown>[] = [];

test.beforeAll(async () => {
  ({ app, page } = await launch(undefined, {}, "public"));
});
test.afterAll(async () => {
  await app?.close();
  const dir = resolve(import.meta.dirname, "../../test-results/p14d-coverage");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "report.json"), JSON.stringify(report, null, 2));
});

const activeTab = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};

for (const [name, url, objective] of targets)
  test(`coverage: ${name}`, async () => {
    test.setTimeout(120_000);
    const opened = await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      url,
    );
    expect(opened?.ok).toBe(true);
    await expect
      .poll(
        async () => {
          const tab = await activeTab();
          return tab?.lifecycle === "ready" && !tab.loading;
        },
        { timeout: 45_000 },
      )
      .toBe(true);
    await page.waitForTimeout(1500);
    const tab = await activeTab();
    if (!tab) throw new Error("No active tab");
    const ref = { tabId: tab.id, pageInstanceId: tab.pageInstanceId };
    const capture = (await page.evaluate((r) => window.morph?.capture.page(r), ref)) as
      | { ok: true; value: CaptureOutcome }
      | { ok: false; error: { code: string } };
    if (!capture.ok || capture.value.status !== "captured") throw new Error("capture failed");
    const graph = capture.value.graph;
    const blocks = graph.blocks;
    const images = blocks.flatMap((b) =>
      b.kind === "image"
        ? [
            {
              order: blocks.indexOf(b),
              src: b.src ? new URL(b.src).hostname : null,
              alt: !!b.alt,
              caption: !!b.caption,
              width: b.width,
              height: b.height,
              region: b.region,
            },
          ]
        : [],
    );
    const sections = graph.sections.map((s) => s.title.slice(0, 60));
    const inspected = await page.evaluate(
      async ({ ref, objective }) => {
        const state = await window.morph?.context.status();
        if (!state?.ok) return null;
        const key = state.value.snapshots.find((s) => s.key.tabId === ref.tabId)?.key;
        if (!key) return null;
        const data = await window.morph?.context.inspect({ objective, sources: [key] });
        return data?.ok ? data.value : null;
      },
      { ref, objective },
    );
    if (!inspected) throw new Error("Context assembly failed");
    const pack: ContextPack = inspected.pack;
    const firstParagraph = blocks.find((b) => b.kind === "paragraph" && b.region === "main");
    const entry = {
      name,
      blocks: blocks.length,
      kinds: Object.fromEntries(
        [...new Set(blocks.map((b) => b.kind))].map((k) => [
          k,
          blocks.filter((b) => b.kind === k).length,
        ]),
      ),
      decorativeImages: graph.coverage.excluded.decorativeImages,
      coverage: graph.coverage.reasons,
      images,
      sections: sections.length,
      sectionTitles: sections,
      pack: {
        records: pack.records.length,
        tokens: pack.estimatedTokens,
        truncated: pack.truncated,
        excluded: pack.excluded,
        includesIntro: pack.records.some((r) => r.reference.evidenceId === firstParagraph?.id),
        kinds: pack.records.map((r) => r.kind),
        sectionsUsed: pack.records.map((r) => (r.headings.at(-1) ?? "(lead)").slice(0, 40)),
        bytesPerRecord: pack.records.map((r) => JSON.stringify(r).length),
        textBytesPerRecord: pack.records.map((r) => r.text.length),
        images: pack.records.filter((r) => r.kind === "image").length,
        requirements: pack.requirements?.map((r) => [r.text, r.matched]),
        limitations: pack.limitations,
      },
    };
    report.push(entry);
    console.log(`p14d ${JSON.stringify(entry)}`);
  });
