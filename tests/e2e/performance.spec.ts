import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ContextPack, LocalCollection, WorkspaceEvent } from "@morph/contracts";
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import {
  desktopDir,
  keychainArgs,
  offlineArgs,
  snapshot,
  tempProfile,
  testEnv,
  views,
} from "./helpers";

/**
 * P13-04 reliability and performance measurements (AD-49). Offline and deterministic: loopback
 * fixtures only, no Gateway request. Each run records medians and worst cases for startup, tab
 * switching, native view resizing, large generated collections, local search, streaming
 * rendering and browsing while a workspace streams. Bounds are generous regression guards; the
 * recorded numbers, not the assertions, are the measurement.
 */
const results: Record<string, unknown> = {};
const out = resolve(import.meta.dirname, "../../test-results/performance");
const stats = (samples: number[]) => {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    n: sorted.length,
    median: Math.round(at(0.5)),
    p95: Math.round(at(0.95)),
    max: Math.round(sorted.at(-1) ?? 0),
  };
};
test.afterAll(() => {
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, "report.json"), JSON.stringify(results, null, 2));
  console.log(`performance ${JSON.stringify(results)}`);
});

async function open(page: Page, url: string) {
  const r = await page.evaluate(
    (input) => window.morph?.browser.execute({ type: "tab.create", input }),
    url,
  );
  expect(r?.ok).toBe(true);
  await expect
    .poll(async () => (await snapshot(page)).tabs.find((t) => t.url === url)?.lifecycle)
    .toBe("ready");
  const tab = (await snapshot(page)).tabs.find((t) => t.url === url);
  if (!tab) throw new Error(`Missing ${url}`);
  return tab;
}

/** Starts sampling the main process event loop; the returned function stops and reports. */
async function mainLoop(app: ElectronApplication) {
  await app.evaluate(() => {
    const state = { last: performance.now(), max: 0, gaps: 0 };
    const timer = setInterval(() => {
      const now = performance.now();
      const gap = now - state.last;
      state.max = Math.max(state.max, gap);
      if (gap > 50) state.gaps++;
      state.last = now;
    }, 5);
    Object.assign(globalThis, {
      stopLoop: () => {
        clearInterval(timer);
        return { maxGapMs: Math.round(state.max), gapsOver50ms: state.gaps };
      },
    });
  });
  return () =>
    app.evaluate(() => (globalThis as unknown as { stopLoop: () => unknown }).stopLoop());
}
/**
 * Samples renderer frames until the returned function is called: the longest gap between
 * animation frames and how many exceeded 50 ms (a blocked renderer). This Electron renderer does
 * not report long-task entries, so frame gaps are the measure.
 */
async function frameGaps(page: Page) {
  await page.evaluate(() => {
    const state = { last: performance.now(), max: 0, slow: 0, frames: 0, on: true };
    const tick = (now: number) => {
      const gap = now - state.last;
      state.max = Math.max(state.max, gap);
      if (gap > 50) state.slow++;
      state.frames++;
      state.last = now;
      if (state.on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    Object.assign(window, {
      stopFrames: () => {
        state.on = false;
        return { frames: state.frames, maxGapMs: Math.round(state.max), over50ms: state.slow };
      },
    });
  });
  return () =>
    page.evaluate(() =>
      (
        window as unknown as {
          stopFrames: () => { frames: number; maxGapMs: number; over50ms: number };
        }
      ).stopFrames(),
    );
}

test("startup: window, shell and managed API readiness", async () => {
  const samples = { window: [] as number[], shell: [] as number[], api: [] as number[] };
  for (let i = 0; i < 3; i++) {
    const begin = Date.now();
    const app = await electron.launch({
      args: [...keychainArgs, ...offlineArgs, desktopDir],
      env: testEnv(tempProfile()),
    });
    try {
      const page = await app.firstWindow();
      samples.window.push(Date.now() - begin);
      await expect(page.getByTestId("canvas")).toBeVisible();
      samples.shell.push(Date.now() - begin);
      await expect
        .poll(
          () =>
            page.evaluate(async () => {
              const s = await window.morph?.api.getState();
              return s?.ok ? s.value.state : null;
            }),
          { intervals: [10] },
        )
        .toBe("ready");
      samples.api.push(Date.now() - begin);
    } finally {
      await app.close();
    }
  }
  results.startup = {
    windowMs: stats(samples.window),
    shellMs: stats(samples.shell),
    apiReadyMs: stats(samples.api),
  };
});

test("tab switching and native view resizing", async () => {
  test.setTimeout(90_000);
  const fx = await startFixtureServer();
  const app = await electron.launch({
    args: [...keychainArgs, ...offlineArgs, desktopDir],
    env: testEnv(tempProfile(), { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" }),
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId("canvas")).toBeVisible();
    const paths = [
      "/capture/article",
      "/capture/records",
      "/capture/reference",
      "/capture/form",
      "/compare/runtime-a",
      "/compare/runtime-b",
    ];
    const tabs = [];
    for (const p of paths) tabs.push(await open(page, `${fx.origin}${p}`));
    const switches: number[] = [];
    for (let i = 0; i < 24; i++) {
      const tab = tabs[i % tabs.length];
      if (!tab) continue;
      const begin = Date.now();
      await page.evaluate(
        (tabId) => window.morph?.browser.execute({ type: "tab.select", tabId }),
        tab.id,
      );
      await expect
        .poll(async () => (await views(app)).attached[0]?.url, { intervals: [2] })
        .toBe(tab.url);
      switches.push(Date.now() - begin);
    }
    const resizes: number[] = [];
    for (const [w, h] of [
      [1100, 760],
      [1440, 900],
      [960, 700],
      [1280, 800],
      [1200, 820],
      [1366, 860],
    ] as const) {
      const before = (await views(app)).attached[0]?.bounds.width;
      const begin = Date.now();
      await app.evaluate(
        ({ BrowserWindow }, size) =>
          BrowserWindow.getAllWindows()[0]?.setContentSize(size.w, size.h),
        { w, h },
      );
      await expect
        .poll(async () => (await views(app)).attached[0]?.bounds.width, { intervals: [2] })
        .not.toBe(before);
      resizes.push(Date.now() - begin);
    }
    results.browsing = { tabSwitchMs: stats(switches), viewResizeMs: stats(resizes) };
    expect(stats(switches).p95).toBeLessThan(1000);
  } finally {
    await app.close();
    await fx.close();
  }
});

test("large generated collections, local search, streaming and browsing during generation", async () => {
  test.setTimeout(120_000);
  const fx = await startFixtureServer();
  const app = await electron.launch({
    args: [...keychainArgs, ...offlineArgs, desktopDir],
    env: testEnv(tempProfile(), { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" }),
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId("canvas")).toBeVisible();
    const a = await open(page, `${fx.origin}/capture/records`);
    const b = await open(page, `${fx.origin}/capture/article`);
    const pack: ContextPack = await page.evaluate(
      async (tabs) => {
        for (const t of tabs) await window.morph?.capture.page(t);
        const state = await window.morph?.context.status();
        if (!state?.ok) throw new Error("Missing status");
        const sources = tabs.map(
          (t) => state.value.snapshots.find((s) => s.key.tabId === t.tabId)?.key,
        );
        const data = await window.morph?.context.inspect({
          objective: "stories points products",
          sources: sources as never,
        });
        if (!data?.ok) throw new Error("Missing context");
        return data.value.pack;
      },
      [a, b].map((t) => ({ tabId: t.id, pageInstanceId: t.pageInstanceId })),
    );
    const seed = pack.records.find(
      (r) =>
        r.reference.unit !== "block" && r.reference.snapshotId === pack.sources[0]?.key.snapshotId,
    );
    if (!seed) throw new Error("Missing record");
    const { lexical, headingMatches, rank, score, ...evidence } = seed;
    // Eight collections of 100 records: the contract maximum a generated interface can hold.
    const collections: LocalCollection[] = Array.from({ length: 8 }, (_, c) => ({
      alias: `c${c + 1}`,
      key: pack.sources[0]?.key as LocalCollection["key"],
      host: seed.reference.blockId,
      records: Array.from({ length: 100 }, (_, n) => ({
        ...evidence,
        text: `${evidence.text} ${c}-${n} item${n % 7}`,
      })) as LocalCollection["records"],
      limited: false,
    }));
    const base = {
      workspaceId: crypto.randomUUID(),
      generationId: crypto.randomUUID(),
      title: "Measured",
      objective: "stories points",
      message: "",
      sources: [a, b].map((t, i) => ({
        tabId: t.id,
        pageInstanceId: t.pageInstanceId,
        navigationEpoch: t.navigationEpoch,
        title: pack.sources[i]?.title ?? "",
        url: pack.sources[i]?.url ?? "",
        status: "captured" as const,
        reason: null,
        key: pack.sources[i]?.key ?? null,
        evidence: 1,
        local: 1,
      })),
      library: "morph-v2" as const,
    };
    const send = (event: WorkspaceEvent) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("workspace:progress", data),
        event,
      );
    await send({ ...base, sequence: 1, state: "capturing" });
    await send({ ...base, sequence: 2, state: "generating", pack, collections });
    await page
      .getByTestId("workspace-list")
      .getByRole("button", { name: /Measured/ })
      .click();
    const view = page.getByTestId("workspace-view");
    await expect(view).toBeVisible();

    // Streaming: 40 growing programs, 25 ms apart, while a tab navigates in the background.
    const sections = collections.map(
      (c) => `SourceSection(1,[Grid([Search(),RecordSort()]),RecordList(["${c.alias}"])])`,
    );
    // The sampler must see a deliberate 120 ms block, or its zero would mean nothing.
    const probe = await frameGaps(page);
    await page.waitForTimeout(50);
    await page.evaluate(() => {
      const end = performance.now() + 120;
      while (performance.now() < end);
    });
    await page.waitForTimeout(50);
    expect((await probe()).over50ms).toBeGreaterThan(0);
    const stopTasks = await frameGaps(page);
    const stopLoop = await mainLoop(app);
    const streamBegin = Date.now();
    const navigation = (async () => {
      const begin = Date.now();
      await page.evaluate(
        ([tabId, input]) => window.morph?.browser.execute({ type: "tab.navigate", tabId, input }),
        [a.id, `${fx.origin}/capture/reference`] as const,
      );
      await expect
        .poll(async () => (await snapshot(page)).tabs.find((t) => t.id === a.id)?.url, {
          intervals: [5],
        })
        .toBe(`${fx.origin}/capture/reference`);
      return Date.now() - begin;
    })();
    let sequence = 3;
    for (let step = 1; step <= 40; step++) {
      const count = Math.ceil((step / 40) * sections.length);
      const body = sections.slice(0, count).join(",");
      await send({
        ...base,
        sequence: sequence++,
        state: "streaming",
        program: `root = Stack([${body}])`,
      });
      await new Promise((r) => setTimeout(r, 25));
    }
    const navigationMs = await navigation;
    const program = `root = Stack([${sections.join(",")}])`;
    await send({ ...base, sequence: sequence++, state: "completed", program });
    const articles = view.locator(".mu-RecordList article");
    await expect(articles).toHaveCount(800, { timeout: 20_000 });
    const streamMs = Date.now() - streamBegin;
    const streamTasks = await stopTasks();
    const loop = await stopLoop();

    // Local search over 800 rendered records: input to settled DOM, measured in the renderer.
    const searches: number[] = [];
    for (const term of ["item3", "0-1", "zzzz", ""]) {
      const ms = await page.evaluate(async (term) => {
        const input = document.querySelector<HTMLInputElement>(
          '[data-testid="workspace-view"] input[type="search"]',
        );
        if (!input) throw new Error("Missing search");
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        const begin = performance.now();
        setter?.call(input, term);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return performance.now() - begin;
      }, term);
      searches.push(ms);
    }
    // Rendering the final 800-record interface from scratch.
    const rerender = await page.evaluate(async () => {
      const begin = performance.now();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - begin;
    });
    results.generated = {
      collections: 8,
      records: 800,
      streamUpdates: 40,
      streamToCompleteMs: streamMs,
      rendererFrames: streamTasks,
      mainLoop: loop,
      navigationDuringStreamMs: navigationMs,
      searchMs: stats(searches),
      idleFrameMs: Math.round(rerender),
    };
    expect(navigationMs).toBeLessThan(5000);
  } finally {
    await app.close();
    await fx.close();
  }
});
