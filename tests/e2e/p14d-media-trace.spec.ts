import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { type CaptureOutcome, type ContextPack, mediaRegistry } from "@morph/contracts";
import { expect, test } from "@playwright/test";
import { launch, snapshot } from "./helpers";

/**
 * P14D amendment media trace. Opens the real English article and records, for every image, how
 * far it travels: DOM discovery (graph image block) → evidence media metadata (pack record) →
 * registry id → main retrieval. Retrieval runs in main through the production resolver and
 * partition (window.morph is not used for it; see the trace hook below). No Gateway request is
 * possible: nothing here calls analysis or generation. Writes test-results/p14d-media/trace.json.
 * Opt-in: MORPH_PUBLIC_COMPAT=1.
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");

const url = "https://en.wikipedia.org/wiki/Photosynthesis";
const objective =
  "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.";

test("media trace: English Photosynthesis", async () => {
  test.setTimeout(180_000);
  const { app, page } = await launch(undefined, { MORPH_MEDIA_TRACE: "1" }, "public");
  try {
    const opened = await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      url,
    );
    expect(opened?.ok).toBe(true);
    const active = async () => {
      const s = await snapshot(page);
      const space = s.spaces.find((x) => x.id === s.activeSpaceId);
      return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
    };
    await expect
      .poll(async () => ((t) => t?.lifecycle === "ready" && !t.loading)(await active()), {
        timeout: 45_000,
      })
      .toBe(true);
    await page.waitForTimeout(1500);
    const tab = await active();
    if (!tab) throw new Error("No active tab");
    // The benchmark must run on the English article, not another language edition.
    expect(new URL(tab.url ?? "").hostname).toBe("en.wikipedia.org");
    const ref = { tabId: tab.id, pageInstanceId: tab.pageInstanceId };
    const capture = (await page.evaluate((r) => window.morph?.capture.page(r), ref)) as
      | { ok: true; value: CaptureOutcome }
      | { ok: false };
    if (!capture.ok || capture.value.status !== "captured") throw new Error("capture failed");
    const blocks = capture.value.graph.blocks.filter((b) => b.kind === "image");
    const pack: ContextPack | null = await page.evaluate(
      async ({ ref, objective }) => {
        const state = await window.morph?.context.status();
        const key = state?.ok && state.value.snapshots.find((s) => s.key.tabId === ref.tabId)?.key;
        if (!key) return null;
        const data = await window.morph?.context.inspect({ objective, sources: [key] });
        return data?.ok ? data.value.pack : null;
      },
      { ref, objective },
    );
    if (!pack) throw new Error("Context assembly failed");
    const registry = mediaRegistry(pack.records);
    // Main-side retrieval through the production resolver (MORPH_MEDIA_TRACE test hook).
    const sources = registry.map((a) => a.media.src);
    const retrieved = (await app.evaluate(
      async (_electron, list) =>
        (
          globalThis as {
            __morphMediaTrace?: (s: string[]) => Promise<unknown[]>;
          }
        ).__morphMediaTrace?.(list) ?? null,
      sources,
    )) as { src: string; status: string; reason?: string; width?: number }[] | null;
    const trace = {
      url: tab.url,
      dom: blocks.map((b) => ({
        id: b.id,
        src: b.src,
        region: b.region,
        width: b.width,
        height: b.height,
        naturalWidth: b.naturalWidth ?? null,
        caption: b.caption?.slice(0, 90) ?? null,
      })),
      packImages: pack.records.flatMap((r, i) =>
        r.kind === "image"
          ? [
              {
                alias: `e${i + 1}`,
                evidenceId: r.reference.evidenceId,
                region: r.region,
                presence: r.reference.presence,
                instructionLike: r.instructionLike,
                src: r.media?.src ?? null,
              },
            ]
          : [],
      ),
      registry: registry.map((a) => ({ id: a.id, alias: a.alias, src: a.media.src })),
      // Passage openings only, for checking replay anchors (public article, ignored directory).
      records: pack.records.map((r, i) => ({
        alias: `e${i + 1}`,
        kind: r.kind,
        text: r.text.slice(0, 240),
        fields: r.fields.length,
      })),
      collections: null,
      retrieved,
    };
    const dir = resolve(import.meta.dirname, "../../test-results/p14d-media");
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, "trace.json"), JSON.stringify(trace, null, 2));
    // Full pack for offline replay checks (public article, ignored directory, never committed).
    writeFileSync(resolve(dir, "pack.json"), JSON.stringify(pack));
    console.log(`p14d-media ${JSON.stringify({ ...trace, dom: trace.dom.length })}`);
  } finally {
    await app.close();
  }
});
