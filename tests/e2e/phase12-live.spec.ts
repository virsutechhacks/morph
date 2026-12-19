import { mkdirSync, readdirSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import type { ContextPack, LocalCollection, WorkspaceEvent } from "@morph/contracts";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { captureWindow, inView, launch, snapshot, views } from "./helpers";
import { exerciseQueries, measureMorph } from "./morph-measure";

/**
 * P14 live acceptance (AD-50). `probe` captures and indexes the target locally with no Gateway
 * call. `live` runs exactly one Morph or workspace generation for one target, then exercises
 * only local controls and checks the P14 ledger did not move. One target per run, no retries;
 * only counts, timings, application-owned status text and usage are printed, never page text.
 */
const single = {
  wikipedia: {
    url: "https://en.wikipedia.org/wiki/Photosynthesis",
    objective:
      "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.",
  },
  news: {
    url: "https://news.ycombinator.com/",
    objective:
      "Explore stories, points and comments. Show whole story records with search, sorting, filtering and source inspection.",
  },
} as const;
const pair = {
  title: "Electron and Tauri process models",
  objective:
    "Compare the Electron and Tauri process models: main or core process, renderer or webview processes, isolation and inter-process communication.",
  urls: [
    "https://www.electronjs.org/docs/latest/tutorial/process-model",
    "https://v2.tauri.app/concept/process-model/",
  ],
} as const;
const mode = process.env.MORPH_P14_BENCHMARK;
const target = process.env.MORPH_P14_TARGET;
const shots = resolve(import.meta.dirname, "../../docs/design/screenshots/p14-live");
const ledger = resolve(import.meta.dirname, "../../apps/api/.p14-budget");
const claims = () => {
  try {
    return readdirSync(ledger).filter((n) => n !== "stop").length;
  } catch {
    throw new Error("Missing Phase 14 benchmark ledger");
  }
};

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

function ready(page: Page, live: boolean) {
  return expect
    .poll(() =>
      page.evaluate(async (live) => {
        const state = await window.morph?.api.getState();
        if (!state?.ok || state.value.state !== "ready") return false;
        const { health } = state.value;
        return (
          health.generationPaused === !live &&
          health.workspacePaused === !live &&
          health.gatewayCredential === "configured" &&
          (!live || health.accounting === "ledger") &&
          health.models.analysis === "google/gemini-3.6-flash-free" &&
          health.models.generation === "google/gemini-4-hydrogen-free"
        );
      }, live),
    )
    .toBe(true);
}

function shooter(app: ElectronApplication, page: Page, name: string) {
  return async (suffix: string) => {
    await page.waitForTimeout(400);
    // Written outside test-results, which Playwright clears at the start of every run.
    mkdirSync(shots, { recursive: true });
    await captureWindow(app, resolve(shots, `${name}-${suffix}.png`));
  };
}
const theme = (page: Page, value: "light" | "dark") =>
  page.evaluate((v) => window.morph?.theme.set(v), value);

// Local capture and context assembly only. Counts, never text.
function probe(page: Page, refs: { tabId: string; pageInstanceId: number }[], objective: string) {
  return page.evaluate(
    async ({ refs, objective }) => {
      const outcomes = [];
      const datasets: number[][] = [];
      for (const ref of refs) {
        const r = await window.morph?.capture.page(ref);
        outcomes.push(r?.ok ? r.value.status : r?.error.code);
        if (r?.ok && r.value.status === "captured")
          datasets.push(
            r.value.graph.blocks.flatMap((b) =>
              "records" in b && Array.isArray(b.records) ? [b.records.length] : [],
            ),
          );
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
        datasets,
        sources: pack?.sources.map((s) => ({
          records: pack.records.filter((r) => r.reference.snapshotId === s.key.snapshotId).length,
          coverage: s.coverage.status,
          pageType: s.pageType,
        })),
        tokens: pack?.estimatedTokens,
        truncated: pack?.truncated,
        limitations: pack?.limitations,
      };
    },
    { refs, objective },
  );
}

test("P14 live single-tab acceptance", async () => {
  const chosen = single[target as keyof typeof single];
  test.skip(
    (mode !== "probe" && mode !== "live") || !chosen,
    "Requires MORPH_P14_BENCHMARK=probe|live and MORPH_P14_TARGET=wikipedia|news",
  );
  if (!chosen || test.info().retry || test.info().repeatEachIndex)
    throw new Error("Select one approved target. Repeats are disabled.");
  test.setTimeout(240000);
  const name = target as string;
  const { app, page } = await launch(undefined, {}, "public");
  try {
    await ready(page, mode === "live");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await theme(page, "light");
    const tab = await open(page, chosen.url, true);
    await page.waitForTimeout(1500);
    if (mode === "probe") {
      const report = await probe(
        page,
        [{ tabId: tab.id, pageInstanceId: tab.pageInstanceId }],
        chosen.objective,
      );
      console.info(`P14 probe ${name}`, JSON.stringify(report));
      expect(report.outcomes).toEqual(["captured"]);
      expect(report.sources?.[0]?.records).toBeGreaterThan(0);
      return;
    }

    const capture = shooter(app, page, name);
    const nativeId = (await views(app)).attached[0]?.webContentsId;
    const originalTime = await inView<number>(app, "performance.timeOrigin");
    await capture("original-light");
    await theme(page, "dark");
    await capture("original-dark");
    await theme(page, "light");
    const mode_ = (label: string) => page.getByRole("button", { name: label, exact: true }).click();
    await mode_("Morph");
    const surface = page.getByTestId("morph-view");
    // Auto Morph stays off: the form offers Settings, and nothing starts before consent.
    await expect(surface.getByTestId("auto-morph-site")).toContainText("Auto Morph is off.");
    await expect(surface).toHaveAttribute("data-state", "idle");
    const startClaims = claims();
    if (startClaims > 6 || readdirSync(ledger).includes("stop"))
      throw new Error("Insufficient authorized attempts");
    await surface.getByRole("textbox", { name: "Objective", exact: true }).fill(chosen.objective);
    await surface.getByRole("checkbox", { name: /Send this objective/ }).check();
    const finish = await measureMorph(page, tab.id);
    const local = await page.evaluateHandle((id) => {
      const seen: { stages: string[]; collections?: LocalCollection[] } = { stages: [] };
      const stop = window.morph?.generation.onProgress((event) => {
        if (event.tabId !== id) return;
        if (seen.stages.at(-1) !== event.state) seen.stages.push(event.state);
        if (event.collections) seen.collections = event.collections;
      });
      return () => {
        stop?.();
        return {
          stages: seen.stages,
          collections: seen.collections?.map((c) => ({
            alias: c.alias,
            held: c.records.length,
            limited: c.limited,
          })),
        };
      };
    }, tab.id);
    const stageText: string[] = [];
    const watch = setInterval(() => {
      void surface
        .locator(".mv-progress [aria-current=step]")
        .first()
        .textContent({ timeout: 200 })
        .then((t) => {
          if (t && stageText.at(-1) !== t) stageText.push(t);
        })
        .catch(() => {});
    }, 150);
    await surface.getByRole("button", { name: "Morph this page" }).click();
    await expect
      .poll(() => surface.getAttribute("data-state"), { timeout: 150000 })
      .toMatch(/^(completed|cancelled|stale|failed)$/);
    clearInterval(watch);
    const generated = claims();
    const state = await surface.getAttribute("data-state");
    if (state !== "completed") {
      console.info(
        "Terminal state",
        state,
        await surface.locator(".mv-status").first().textContent(),
        JSON.stringify(await finish()),
        JSON.stringify({ claims: generated - startClaims }),
      );
      await capture("failure");
      throw new Error("Live generation did not complete");
    }
    await expect(surface.locator(".mu-stack")).toBeVisible();
    await capture("morph-light");
    const overflow = () =>
      surface.locator(".mv-scroll").evaluate((el) => el.scrollWidth > el.clientWidth);
    const desktopOverflow = await overflow();
    await theme(page, "dark");
    await capture("morph-dark");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 760));
    await capture("morph-narrow-dark");
    expect(await overflow()).toBe(false);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await theme(page, "light");
    await surface.locator(".mu-cite").first().click();
    await expect(surface.locator("aside article p")).toBeVisible();
    const report = await finish();
    await capture("source-light");
    await theme(page, "dark");
    await capture("source-dark");
    await theme(page, "light");
    await surface.getByLabel("Close sources").click();
    const counts = await surface.locator(".mu-count").allTextContents();
    const checks = await exerciseQueries(surface, report.linked);
    const disclosure = surface.locator(".mu summary").first();
    if (await disclosure.isVisible()) {
      await disclosure.press("Enter");
      checks.expanded = await surface.locator(".mu details[open]").first().isVisible();
      await capture("expanded");
      await disclosure.press("Enter");
    }
    const panels = surface.locator(".mu-tabs button");
    if ((await panels.count()) > 1) {
      await panels.nth(1).click();
      checks.tabChanged = (await panels.nth(1).getAttribute("aria-pressed")) === "true";
      await capture("panel");
      await panels.first().click();
    }
    const seen = await local.evaluate((read) => read());
    console.info(
      `P14 ${name}`,
      JSON.stringify({ report, seen, stageText, counts, checks, desktopOverflow }),
    );

    // Original keeps the same live document; Morph returns to the completed result.
    await mode_("Original");
    await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(nativeId);
    expect(await inView<number>(app, "performance.timeOrigin")).toBe(originalTime);
    await mode_("Morph");
    await expect(surface).toHaveAttribute("data-state", "completed");
    // Asking again for the same objective on the same document reuses the result. Consent is
    // per request, so it is given again first.
    await expect(surface.getByRole("button", { name: "Refresh" })).toBeDisabled();
    await surface.getByRole("checkbox", { name: /Send this objective/ }).check();
    await surface.getByRole("button", { name: "Refresh" }).click();
    await expect(surface.locator(".mv-status")).toContainText("No request was sent", {
      timeout: 15000,
    });
    await expect(surface).toHaveAttribute("data-state", "completed");
    await expect(surface.locator(".mu-stack")).toBeVisible();
    const after = claims();
    console.info(
      "P14 usage",
      JSON.stringify({ generationClaims: generated - startClaims, localClaims: after - generated }),
    );
    expect(after).toBe(generated);
    expect(report.metrics?.analysis.evidence).toBe("verified");
    expect(report.matched).toBe(report.bindings);
    expect(report.pinned).toBe(true);
    expect(report.sourceMatches).toBe(true);
    expect(desktopOverflow).toBe(false);
    expect(Object.values(checks)).not.toContain(false);
    expect(seen.stages).not.toContain("failed");
  } finally {
    await app.close();
  }
});

// Only a fresh operator-configured benchmark profile can run the packaged workspace.
async function workspaceBrowser() {
  const profile = process.env.MORPH_P14_PROFILE;
  if (!profile) return launch(undefined, {}, "public");
  if (
    mode !== "live" ||
    !/^\/private\/tmp\/morph-p14-operator\.[a-zA-Z0-9]+$/.test(profile) ||
    realpathSync(profile) !== profile
  )
    throw new Error("Isolated operator profile required");
  const bundle = process.env.MORPH_VERIFIED_APP;
  if (!bundle) throw new Error("Verified bundle required");
  const app = await electron.launch({
    executablePath: resolve(bundle, "Contents/MacOS/MORPH"),
    args: [`--user-data-dir=${profile}`],
    env: { ...process.env, MORPH_BENCHMARK_LEDGER: resolve(ledger, "..") },
  });
  try {
    const page = await app.firstWindow();
    expect(
      await app.evaluate(({ app }, p) => app.isPackaged && app.getPath("userData") === p, profile),
    ).toBe(true);
    await expect(page.getByTestId("new-tab-input")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const result = await window.morph?.api.getState();
          return (
            result?.ok &&
            result.value.state === "ready" &&
            result.value.health.accounting === "ledger" &&
            result.value.health.credentialSource === "secure-storage"
          );
        }),
      )
      .toBe(true);
    console.info(
      "Packaged workspace verified isolated profile, secure storage and ledger after restart",
    );
    return { app, page };
  } catch (error) {
    await app.close();
    throw error;
  }
}

test("P14 live workspace acceptance", async () => {
  test.skip(
    (mode !== "probe" && mode !== "live") || target !== "workspace",
    "Requires MORPH_P14_BENCHMARK=probe|live and MORPH_P14_TARGET=workspace",
  );
  if (test.info().retry || test.info().repeatEachIndex) throw new Error("Repeats are disabled.");
  test.setTimeout(300000);
  const { app, page } = await workspaceBrowser();
  try {
    await ready(page, mode === "live");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await theme(page, "light");
    const tabs = [];
    for (const [i, url] of pair.urls.entries()) tabs.push(await open(page, url, i === 0));
    await page.waitForTimeout(1500);
    if (mode === "probe") {
      const report = await probe(
        page,
        tabs.map((t) => ({ tabId: t.id, pageInstanceId: t.pageInstanceId })),
        pair.objective,
      );
      console.info("P14 probe workspace", JSON.stringify(report));
      expect(report.outcomes).toEqual(["captured", "captured"]);
      expect(report.sources?.every((s) => s.records > 0)).toBe(true);
      return;
    }

    const capture = shooter(app, page, "workspace");
    const startClaims = claims();
    if (startClaims > 6 || readdirSync(ledger).includes("stop"))
      throw new Error("Insufficient authorized attempts");
    const probeHandle = await page.evaluateHandle(() => {
      let start = 0;
      let completed: number | null = null;
      let firstComponentMs: number | null = null;
      const observe = () => {
        if (
          start &&
          firstComponentMs === null &&
          document.querySelector(".ws .mu-stack > *:first-child")?.getClientRects().length
        )
          firstComponentMs = performance.now() - start;
      };
      const observer = new MutationObserver(observe);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden"],
      });
      let last: WorkspaceEvent | undefined;
      let pack: ContextPack | undefined;
      const stages: string[] = [];
      const stop = window.morph?.workspace.onProgress((event) => {
        if (event.state === "capturing" && event.sequence === 1) start = performance.now();
        if (stages.at(-1) !== event.state) stages.push(event.state);
        last = { ...last, ...event } as WorkspaceEvent;
        if (event.pack) pack = event.pack;
        if (event.state === "completed") completed = performance.now() - start;
      });
      return () => {
        stop?.();
        observe();
        observer.disconnect();
        const program = last?.program ?? "";
        const sourceOf = (alias: string) => {
          const record = pack?.records[Number(alias.slice(1).split(".")[0]) - 1];
          return pack?.sources.findIndex((s) => s.key.snapshotId === record?.reference.snapshotId);
        };
        const cited = Array.from(program.matchAll(/"(e\d+(?:\.\d+)?)"/g), (m) => m[1] ?? "");
        return {
          state: last?.state,
          stages,
          completionMs: completed,
          firstComponentMs,
          components: Array.from(program.matchAll(/([A-Z][a-zA-Z]+)\(/g), (m) => m[1]),
          sources: last?.sources.map((s) => ({ status: s.status, evidence: s.evidence })),
          packRecords: pack?.records.length,
          packTokens: pack?.estimatedTokens,
          citedBySource: [0, 1].map((n) => cited.filter((a) => sourceOf(a) === n).length),
          // The plan's validated compare pairings, by source span only (AD-49).
          comparePairs: (last?.intent?.relationships ?? [])
            .filter((r) => r.intent === "compare")
            .map((r) => [sourceOf(r.left), sourceOf(r.right)]),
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
    await composer.getByRole("textbox", { name: "Objective" }).fill(pair.objective);
    await composer.getByRole("textbox", { name: "Title" }).fill(pair.title);
    await composer.getByRole("checkbox", { name: /Send this objective/ }).check();
    // Responsiveness while the workspace generates: main-process loop and renderer frame gaps.
    await app.evaluate(() => {
      const s = { last: performance.now(), max: 0, slow: 0 };
      const timer = setInterval(() => {
        const now = performance.now();
        s.max = Math.max(s.max, now - s.last);
        if (now - s.last > 50) s.slow++;
        s.last = now;
      }, 5);
      Object.assign(globalThis, {
        stopLoop: () => {
          clearInterval(timer);
          return { maxGapMs: Math.round(s.max), over50ms: s.slow };
        },
      });
    });
    await page.evaluate(() => {
      const s = { last: performance.now(), max: 0, slow: 0, on: true };
      const tick = (now: number) => {
        s.max = Math.max(s.max, now - s.last);
        if (now - s.last > 50) s.slow++;
        s.last = now;
        if (s.on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      Object.assign(window, {
        stopFrames: () => {
          s.on = false;
          return { maxGapMs: Math.round(s.max), over50ms: s.slow };
        },
      });
    });
    await composer.getByRole("button", { name: "Create workspace" }).click();
    const view = page.getByTestId("workspace-view");
    await expect(view).toBeVisible();
    // Browsing stays available: switch to a source tab mid-generation, then return.
    await expect
      .poll(() => view.getAttribute("data-state"), { timeout: 60000 })
      .toMatch(/^(analyzing|generating|streaming|completed|failed|cancelled|stale)$/);
    const switchStart = Date.now();
    const midState = await view.getAttribute("data-state");
    await page.locator(`[data-tab-id="${tabs[1]?.id}"]`).first().click();
    await expect
      .poll(async () => (await views(app)).attached[0]?.url.split("#")[0], { intervals: [5] })
      .toBe(pair.urls[1]);
    const browsingSwitchMs = Date.now() - switchStart;
    await page
      .getByTestId("workspace-list")
      .getByRole("button", { name: new RegExp(pair.title) })
      .click();
    await expect(view).toBeVisible();
    await expect
      .poll(() => view.getAttribute("data-state"), { timeout: 200000 })
      .toMatch(/^(completed|cancelled|stale|failed)$/);
    const responsiveness = {
      midState,
      browsingSwitchMs,
      main: await app.evaluate(() =>
        (globalThis as unknown as { stopLoop: () => unknown }).stopLoop(),
      ),
      renderer: await page.evaluate(() =>
        (window as unknown as { stopFrames: () => unknown }).stopFrames(),
      ),
    };
    const generated = claims();
    const report = await probeHandle.evaluate((finish) => finish());
    console.info("P14 workspace", JSON.stringify(report));
    if (report.state !== "completed") {
      console.info(
        "Terminal status",
        await view.getByTestId("workspace-status").textContent(),
        JSON.stringify({ claims: generated - startClaims }),
      );
      await capture("failure");
      throw new Error("Live workspace did not complete");
    }
    await expect(view.locator(".mu-stack")).toBeVisible();
    await capture("light");
    // Comparison shape only: row counts, absent cells and per-column citations, never values.
    const checks = await exerciseQueries(view);
    console.info("Local workspace interactions", JSON.stringify(checks));
    const comparison = await view.locator(".mu-table table").evaluateAll((tables) =>
      tables
        .filter((t) => t.querySelector("caption")?.textContent?.startsWith("Source comparison"))
        .map((t) => {
          const rows = Array.from(t.querySelectorAll("tbody tr"));
          const other = rows.filter((r) =>
            ["Other points", "Points"].includes(r.querySelector("th")?.textContent ?? ""),
          );
          const related = rows.filter((r) => r.getAttribute("data-relation") === "related");
          return {
            caption: t.querySelector("caption")?.textContent,
            aligned: rows.length - other.length,
            equivalent: rows.filter((r) => r.getAttribute("data-relation") === "equivalent").length,
            related: related.length,
            relatedCitesBySource: [1, 2].map(
              (n) =>
                related.flatMap((r) =>
                  Array.from(r.querySelectorAll(`.mu-cite[data-source="${n}"]`)),
                ).length,
            ),
            missing: t.querySelectorAll("td[data-missing]").length,
            citesBySource: [1, 2].map(
              (n) => t.querySelectorAll(`.mu-cite[data-source="${n}"]`).length,
            ),
            uncited: Array.from(t.querySelectorAll("td p")).filter(
              (p) => !p.querySelector(".mu-cite"),
            ).length,
          };
        }),
    );
    await theme(page, "dark");
    await capture("dark");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 760));
    await capture("narrow-dark");
    expect(
      await view.locator(".mv-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await theme(page, "light");
    await view.locator(".mu-cite").first().click();
    const aside = view.getByLabel("Evidence by source");
    await expect(aside).toBeVisible();
    await aside.getByRole("button", { name: "All evidence" }).click();
    const evidenceGroups = await aside.getByRole("region").count();
    await capture("evidence-light");
    await theme(page, "dark");
    await capture("evidence-dark");
    await theme(page, "light");
    const after = claims();
    console.info(
      "P14 workspace checks",
      JSON.stringify({
        comparison,
        responsiveness,
        evidenceGroups,
        generationClaims: generated - startClaims,
        localClaims: after - generated,
      }),
    );
    expect(after).toBe(generated);
    // An approved source destination opens in a new tab; the workspace stays in the sidebar.
    const before = (await snapshot(page)).tabs.length;
    await aside.getByRole("button", { name: "View source" }).first().click();
    await expect
      .poll(async () => (await snapshot(page)).tabs.length, { timeout: 15000 })
      .toBe(before + 1);
    await expect(view).toBeHidden();
    const opened = (await views(app)).attached[0]?.url.split("#")[0] ?? "";
    const navigated = pair.urls.some((u) => opened.startsWith(u.replace(/\/$/, "")));
    console.info("P14 workspace navigation", JSON.stringify({ navigated }));
    expect(navigated).toBe(true);
    expect(claims()).toBe(generated);
    expect(report.sources?.every((s) => s.status === "captured" && s.evidence > 0)).toBe(true);
    expect(report.metrics?.analysis.evidence).toBe("verified");
    expect(report.citedBySource.every((n) => n > 0)).toBe(true);
    expect(Object.values(checks)).not.toContain(false);
    expect(comparison.every((c) => c.uncited === 0)).toBe(true);
  } finally {
    await app.close();
  }
});
