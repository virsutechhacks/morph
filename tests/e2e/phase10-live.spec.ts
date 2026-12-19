import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { ContextPack, WorkspaceEvent } from "@morph/contracts";
import { expect, type Page, test } from "@playwright/test";
import { captureWindow, launch, snapshot, views } from "./helpers";

/**
 * P10 multi-tab workspace benchmark (AD-46). `probe` captures and indexes the pair locally with
 * no Gateway call, to confirm both sources are eligible. `consent-live` runs one workspace
 * generation. One pair per run, no retries, and only counts, timings and usage are printed.
 */
const pairs = {
  "electron-tauri": {
    title: "Electron and Tauri process models",
    objective:
      "Compare the Electron and Tauri process models: main or core process, renderer or webview processes, isolation and inter-process communication.",
    urls: [
      "https://www.electronjs.org/docs/latest/tutorial/process-model",
      "https://v2.tauri.app/concept/process-model/",
    ],
  },
} as const;
const unrelated = "https://example.com/";
const shots = resolve(import.meta.dirname, "../../docs/design/screenshots/p10-live");
const mode = process.env.MORPH_P10_BENCHMARK;
const pair = pairs[process.env.MORPH_P10_TARGET as keyof typeof pairs];

async function open(page: Page, url: string, first: boolean) {
  if (!first) await page.getByTestId("new-tab-button").click();
  await page.getByTestId("new-tab-input").fill(url);
  await page.getByTestId("new-tab-input").press("Enter");
  const ready = async () =>
    (await snapshot(page)).tabs.find(
      (t) => t.url?.split("#")[0] === url && t.lifecycle === "ready",
    );
  await expect.poll(async () => !!(await ready()), { timeout: 30000 }).toBe(true);
  await expect.poll(async () => (await ready())?.loading, { timeout: 30000 }).toBe(false);
  const tab = await ready();
  if (!tab) throw new Error("Source did not load");
  return tab;
}

test("P10 two-source workspace", async () => {
  test.skip(
    mode !== "probe" && mode !== "consent-live",
    "Requires MORPH_P10_BENCHMARK=probe or consent-live",
  );
  if (!pair || test.info().retry || test.info().repeatEachIndex)
    throw new Error("Select one approved pair. Repeats are disabled.");
  test.setTimeout(240000);
  const { app, page } = await launch(undefined, {}, "public");
  try {
    await expect
      .poll(() =>
        page.evaluate(async (live) => {
          const state = await window.morph?.api.getState();
          if (!state?.ok || state.value.state !== "ready") return false;
          const { health } = state.value;
          return (
            health.workspacePaused === !live &&
            health.gatewayCredential === "configured" &&
            health.models.analysis === "google/gemini-3.6-flash-free" &&
            health.models.generation === "google/gemini-4-hydrogen-free"
          );
        }, mode === "consent-live"),
      )
      .toBe(true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await page.evaluate(() => window.morph?.theme.set("light"));
    const tabs = [];
    for (const [i, url] of pair.urls.entries()) tabs.push(await open(page, url, i === 0));
    const other = await open(page, unrelated, false);
    await page.waitForTimeout(1500);

    if (mode === "probe") {
      // Local capture and context assembly only. Prints eligibility and counts, never text.
      const probe = await page.evaluate(
        async ({ refs, objective }) => {
          const outcomes = [];
          for (const ref of refs) {
            const r = await window.morph?.capture.page(ref);
            outcomes.push(r?.ok ? r.value.status : r?.error.code);
          }
          const state = await window.morph?.context.status();
          const keys = state?.ok
            ? refs.flatMap((ref) => {
                const key = state.value.snapshots.find((s) => s.key.tabId === ref.tabId)?.key;
                return key ? [key] : [];
              })
            : [];
          const data =
            keys.length === refs.length
              ? await window.morph?.context.inspect({ objective, sources: keys })
              : null;
          const pack = data?.ok ? data.value.pack : null;
          return {
            outcomes,
            sources: pack?.sources.map((s) => ({
              records: pack.records.filter((r) => r.reference.snapshotId === s.key.snapshotId)
                .length,
              coverage: s.coverage.status,
              pageType: s.pageType,
            })),
            tokens: pack?.estimatedTokens,
            truncated: pack?.truncated,
            limitations: pack?.limitations,
          };
        },
        {
          refs: tabs.map((t) => ({ tabId: t.id, pageInstanceId: t.pageInstanceId })),
          objective: pair.objective,
        },
      );
      console.info("P10 probe", JSON.stringify(probe));
      expect(probe.outcomes).toEqual(["captured", "captured"]);
      expect(probe.sources?.every((s) => s.records > 0)).toBe(true);
      return;
    }

    // Measure in the renderer; return only counts, timings and usage.
    const probe = await page.evaluateHandle(() => {
      let start = 0;
      let first: number | null = null;
      let completed: number | null = null;
      let last: WorkspaceEvent | undefined;
      let pack: ContextPack | undefined;
      let collections: WorkspaceEvent["collections"];
      let previews = 0;
      const observer = new MutationObserver(() => {
        if (!start || first !== null) return;
        const root = document.querySelector("[data-testid=workspace-view] .mu-stack");
        if (root && Array.from(root.children).some((c) => c.getClientRects().length > 0))
          first = performance.now() - start;
      });
      observer.observe(document.body, { childList: true, subtree: true });
      const stop = window.morph?.workspace.onProgress((event) => {
        if (event.state === "capturing" && event.sequence === 1) start = performance.now();
        last = { ...last, ...event } as WorkspaceEvent;
        if (event.pack) pack = event.pack;
        if (event.collections) collections = event.collections;
        if (event.state === "streaming") previews++;
        if (event.state === "completed") completed = performance.now() - start;
      });
      return () => {
        observer.disconnect();
        stop?.();
        const program = last?.program ?? "";
        const sourceOf = (alias: string) => {
          const record = pack?.records[Number(alias.slice(1).split(".")[0]) - 1];
          return pack?.sources.findIndex((s) => s.key.snapshotId === record?.reference.snapshotId);
        };
        const cited = Array.from(program.matchAll(/"(e\d+(?:\.\d+)?)"/g), (m) => m[1] ?? "");
        const bySource = [0, 1].map((n) => cited.filter((a) => sourceOf(a) === n).length);
        const collectionsUsed = Array.from(program.matchAll(/"(c\d)"/g), (m) => m[1]);
        return {
          state: last?.state,
          message: last?.state === "completed" ? "" : last?.message,
          firstComponentMs: first,
          completionMs: completed,
          previews,
          components: Array.from(program.matchAll(/([A-Z][a-zA-Z]+)\(/g), (m) => m[1]),
          sources: last?.sources.map((s) => ({
            status: s.status,
            evidence: s.evidence,
            local: s.local,
            reason: s.reason,
          })),
          packRecords: pack?.records.length,
          packTokens: pack?.estimatedTokens,
          truncated: pack?.truncated,
          collections: collections?.map((c) => c.records.length),
          citedBySource: bySource,
          collectionsUsed,
          metrics: last?.metrics,
          diagnostics: last?.diagnostics,
        };
      };
    });

    await page.getByTestId("workspace-button").click();
    const composer = page.getByTestId("workspace-composer");
    await expect(composer).toBeVisible();
    for (const tab of tabs)
      await composer.locator(`li[data-tab-id="${tab.id}"]`).getByRole("checkbox").check();
    await expect(
      composer.getByRole("list", { name: "Selected sources" }).locator("li"),
    ).toHaveCount(2);
    await composer.getByRole("textbox", { name: "Objective" }).fill(pair.objective);
    await composer.getByRole("textbox", { name: "Title" }).fill(pair.title);
    await composer.getByRole("checkbox", { name: /Send this objective/ }).check();
    await composer.getByRole("button", { name: "Create workspace" }).click();
    const view = page.getByTestId("workspace-view");
    await expect(view).toBeVisible();
    await expect
      .poll(() => view.getAttribute("data-state"), { timeout: 180000 })
      .toMatch(/^(completed|cancelled|stale|failed)$/);
    const capture = async (suffix: string) => {
      await page.waitForTimeout(400);
      // Written outside test-results, which Playwright clears at the start of every run.
      mkdirSync(shots, { recursive: true });
      await captureWindow(app, resolve(shots, `workspace-${suffix}.png`));
    };
    const report = await probe.evaluate((finish) => finish());
    console.info("P10 workspace", JSON.stringify(report));
    if (report.state !== "completed") {
      await capture("failure");
      throw new Error("Live workspace did not complete");
    }
    await expect(view.locator(".mu-stack")).toBeVisible();
    await capture("light");
    const overflow = () =>
      view.locator(".mv-scroll").evaluate((el) => el.scrollWidth > el.clientWidth);
    const desktopOverflow = await overflow();
    await page.evaluate(() => window.morph?.theme.set("dark"));
    await capture("dark");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 700));
    await capture("narrow");
    const narrowOverflow = await overflow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await page.evaluate(() => window.morph?.theme.set("light"));

    // Local interactions: no Gateway call. Counts only.
    const interactions: Record<string, boolean | number> = {};
    const searchbox = view.getByRole("searchbox").first();
    if (await searchbox.count()) {
      const list = view.locator(".mu article");
      const before = await list.count();
      await searchbox.fill("zzzz-no-such-term");
      interactions.searchEmptied = (await list.count()) < before;
      await searchbox.fill("");
      interactions.searchRestored = (await list.count()) === before;
    }
    const tabsControl = view.locator(".mu-tabs button");
    if ((await tabsControl.count()) > 1) {
      await tabsControl.nth(1).click();
      interactions.tabSwitched = (await tabsControl.nth(1).getAttribute("aria-pressed")) === "true";
      await tabsControl.nth(0).click();
    }
    await view.locator(".mu-cite").first().click();
    const aside = view.getByLabel("Evidence by source");
    await expect(aside).toBeVisible();
    await aside.getByRole("button", { name: "All evidence" }).click();
    interactions.evidenceGroups = await aside.getByRole("region").count();
    await capture("evidence");
    console.info(
      "P10 interactions",
      JSON.stringify({ interactions, desktopOverflow, narrowOverflow }),
    );

    // An approved source destination opens in a new tab; the workspace stays in the sidebar.
    const before = (await snapshot(page)).tabs.length;
    await aside.getByRole("button", { name: "View source" }).first().click();
    await expect
      .poll(async () => (await snapshot(page)).tabs.length, { timeout: 15000 })
      .toBe(before + 1);
    await expect(view).toBeHidden();
    await expect.poll(async () => (await views(app)).attached.length).toBe(1);
    const opened = (await views(app)).attached[0]?.url.split("#")[0] ?? "";
    expect(pair.urls.some((u) => opened.startsWith(u.replace(/\/$/, "")))).toBe(true);
    expect(report.sources?.every((s) => s.status === "captured" && s.evidence > 0)).toBe(true);
    expect(report.citedBySource.every((n) => n > 0) || report.collectionsUsed.length > 0).toBe(
      true,
    );
    expect((await snapshot(page)).tabs.some((t) => t.id === other.id)).toBe(true);
    expect(report.metrics?.analysis.evidence).toBe("verified");
  } finally {
    await app.close();
  }
});
