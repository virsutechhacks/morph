import type { ContextPack, LocalCollection, MorphEvent } from "@morph/contracts";
import type { Locator, Page } from "@playwright/test";

// Keep all page text inside the test renderer. Return only counts, timings and model usage.
export async function measureMorph(page: Page, tabId: string) {
  const probe = await page.evaluateHandle((id) => {
    let start = 0;
    let first: number | null = null;
    let completed: number | null = null;
    let generationId = "";
    let pack: ContextPack | undefined;
    let collections: LocalCollection[] = [];
    let metrics: MorphEvent["metrics"];
    let diagnostics: MorphEvent["diagnostics"];
    let terminalMs: number | null = null;
    let previews = 0;
    let components: string[] = [];
    let state = "idle";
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
      state = event.state;
      if (event.diagnostics) diagnostics = event.diagnostics;
      if (["completed", "failed", "cancelled", "stale"].includes(state))
        terminalMs = performance.now() - start;
      if (event.pack) pack = event.pack;
      if (event.collections) collections = event.collections;
      if (event.state === "streaming") previews++;
      if (event.state !== "completed" || !event.program) return;
      completed = performance.now() - start;
      metrics = event.metrics;
      components = Array.from(event.program.matchAll(/([A-Z][a-zA-Z]+)\(/g), (m) => m[1] ?? "");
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
    return async () => {
      observe();
      stop?.();
      observer.disconnect();
      // Resolve a citation as the renderer does: eN and eN.M from the pack, cN:M from the
      // renderer-held collection members.
      const resolve = (label: string | null | undefined) => {
        const member = label?.match(/^Inspect source (c\d+):(\d+)$/);
        if (member) {
          const record = collections.find((c) => c.alias === member[1])?.records[
            Number(member[2]) - 1
          ];
          return record
            ? { text: record.text, fields: record.fields, target: record.reference.target }
            : null;
        }
        const id = label?.match(/^Inspect source e(\d+)(?:\.(\d+))?$/);
        const record = pack?.records[Number(id?.[1]) - 1];
        if (!id || !record) return null;
        const field = id[2] === undefined ? null : record.fields[Number(id[2])];
        return field === null
          ? { text: record.text, fields: record.fields, target: record.reference.target }
          : { text: field?.text, fields: [], target: field?.url ?? null };
      };
      const expected = resolve(
        document.querySelector(".mv:not([hidden]) .mu-cite")?.getAttribute("aria-label"),
      )?.text;
      const inspected = document.querySelector(".mv:not([hidden]) aside article p")?.textContent;
      const citations = Array.from(document.querySelectorAll(".mv:not([hidden]) .mu .mu-cite"));
      const linked: string[] = [];
      let exactValues = 0;
      for (const cite of citations) {
        const label = cite.getAttribute("aria-label");
        const item = resolve(label);
        if (!label || !item) continue;
        if (item.target) linked.push(label);
        const value = item.text;
        const node = cite.closest("tr") ?? cite.parentElement;
        const fields = item.fields.flatMap((f) =>
          f.text?.trim() && !/^[|·•\s]+$/u.test(f.text) ? [f.text.trim()] : [],
        );
        if (
          fields.length
            ? fields.every((text) => node?.textContent?.includes(text))
            : value && node?.textContent?.includes(value)
        )
          exactValues++;
      }
      const source = pack?.sources[0];
      const indexed =
        pack &&
        source &&
        (await window.morph?.context.inspect({ objective: pack.objective, sources: [source.key] }));
      const pinned =
        !!indexed?.ok &&
        indexed.value.pack.requestId === pack?.requestId &&
        JSON.stringify(indexed.value.pack.records) === JSON.stringify(pack?.records);
      return {
        state,
        components,
        linked,
        exactValues,
        citations: citations.length,
        pinned,
        records: pack?.records.length,
        revision: source?.key.captureRevision,
        coverage: source?.coverage.status,
        truncated: pack?.truncated,
        firstComponentMs: first,
        completionMs: completed,
        previews,
        bindings,
        matched,
        metrics,
        diagnostics,
        terminalMs,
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

// Exercise real controls only when present. Compare scoped citation IDs, never log story text.
export async function exerciseQueries(surface: Locator, linked?: string[]) {
  const controls = surface.locator(".mu");
  const search = controls.getByRole("searchbox").first();
  const sort = controls.getByLabel("Sort records").first();
  const filter = controls.getByLabel("Filter records").first();
  const rows = controls
    .locator(".mu-RecordList, .mu-CardCollection, .mu-Selection, .mu-table, .mu-Accordion")
    .first();
  const order = () =>
    rows.locator(".mu-cite").evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
  const original = await order();
  const checks: Record<string, boolean | number> = { rows: original.length };
  if (await search.isVisible()) {
    await search.fill("zz-no-such-story-047294");
    checks.searchEmpty = await controls.getByText("No matching records").first().isVisible();
    await search.clear();
    checks.searchRestored = JSON.stringify(await order()) === JSON.stringify(original);
  }
  if (await sort.isVisible()) {
    await sort.selectOption("ascending");
    const ascending = await order();
    await sort.selectOption("descending");
    const descending = await order();
    checks.sortReversed =
      ascending.length > 1 && JSON.stringify(ascending.reverse()) === JSON.stringify(descending);
    await sort.selectOption("source");
    checks.orderRestored = JSON.stringify(await order()) === JSON.stringify(original);
  }
  const selection = controls.locator(".mu-Selection input").first();
  if (await selection.isVisible()) {
    await selection.check();
    checks.selected = await selection.isChecked();
  }
  if (await filter.isVisible()) {
    const selected = await selection.isVisible();
    await filter.selectOption(selected ? "selected" : "links");
    checks.filteredRows = await rows.locator(".mu-cite").count();
    checks.filterApplied = (await filter.inputValue()) === (selected ? "selected" : "links");
    if (linked && !selected)
      checks.filterMatches =
        JSON.stringify(await order()) ===
        JSON.stringify(original.filter((id) => id && linked.includes(id)));
    await filter.selectOption("all");
    checks.filterRestored = JSON.stringify(await order()) === JSON.stringify(original);
  }
  if (await selection.isVisible()) await selection.uncheck();
  return checks;
}
