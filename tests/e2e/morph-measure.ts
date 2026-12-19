import type { ContextPack, MorphEvent } from "@morph/contracts";
import type { Page } from "@playwright/test";

// Keep all page text inside the test renderer. Return only counts, timings and model usage.
export async function measureMorph(page: Page, tabId: string) {
  const probe = await page.evaluateHandle((id) => {
    let start = 0;
    let first: number | null = null;
    let completed: number | null = null;
    let generationId = "";
    let pack: ContextPack | undefined;
    let metrics: MorphEvent["metrics"];
    let previews = 0;
    let bindings = 0;
    let matched = 0;
    const observe = () => {
      if (!start || first !== null) return;
      const root = document.querySelector(".mv:not([hidden]) .mu-stack");
      if (root && Array.from(root.children).some((c) => c.getClientRects().length > 0))
        first = performance.now() - start;
    };
    const observer = new MutationObserver(observe);
    observer.observe(document.body, { childList: true, subtree: true });
    const stop = window.morph?.generation.onProgress((event) => {
      if (event.tabId !== id) return;
      if (event.state === "capturing" && !start) {
        start = performance.now();
        generationId = event.generationId;
      }
      if (generationId !== event.generationId) return;
      if (event.pack) pack = event.pack;
      if (event.state === "streaming") previews++;
      if (event.state !== "completed" || !event.program) return;
      completed = performance.now() - start;
      metrics = event.metrics;
      for (const [, recordId, offset] of event.program.matchAll(/"e(\d+)(?:\.(\d+))?"/g)) {
        const record = pack?.records[Number(recordId) - 1];
        const text = offset === undefined ? record?.text : record?.fields[Number(offset)]?.text;
        bindings++;
        if (
          record &&
          text?.trim() &&
          record.reference.tabId === id &&
          record.reference.captureRevision === event.captureRevision &&
          record.reference.snapshotId === pack?.sources[0]?.key.snapshotId
        )
          matched++;
      }
    });
    return () => {
      observe();
      stop?.();
      observer.disconnect();
      const citation = document
        .querySelector(".mv:not([hidden]) .mu-cite")
        ?.getAttribute("aria-label");
      const alias = citation?.match(/^Inspect source e(\d+)(?:\.(\d+))?$/);
      const record = pack?.records[Number(alias?.[1]) - 1];
      const expected =
        alias?.[2] === undefined ? record?.text : record?.fields[Number(alias[2])]?.text;
      const inspected = document.querySelector(".mv:not([hidden]) aside article p")?.textContent;
      return {
        firstComponentMs: first,
        completionMs: completed,
        previews,
        bindings,
        matched,
        metrics,
        sourceMatches: !!expected && inspected === expected,
      };
    };
  }, tabId);
  return async () => {
    const results = await probe.evaluate((read) => read());
    await probe.dispose();
    return results;
  };
}
