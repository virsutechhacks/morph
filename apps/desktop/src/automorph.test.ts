import type { AutoMorphPreferences, BrowserSnapshot, MorphEvent } from "@morph/contracts";
import { describe, expect, test, vi } from "vitest";
import { AutoMorph, autoMorphLimits } from "./automorph.js";

const tab = (overrides: Partial<BrowserSnapshot["tabs"][number]> = {}) =>
  ({
    id: "tab_a",
    url: "https://en.wikipedia.org/wiki/Orchid",
    lifecycle: "ready",
    pageInstanceId: 1,
    navigationEpoch: 0,
    viewMode: "original",
    ...overrides,
  }) as BrowserSnapshot["tabs"][number];
const ready = {
  state: "ready",
  health: {
    status: "ok",
    version: "0",
    gatewayCredential: "configured",
    generationPaused: false,
    models: { analysis: "a", generation: "g" },
  },
} as const;

function setup(prefs: AutoMorphPreferences = { enabled: false, sites: [] }) {
  let stored = prefs;
  let clock = 0;
  const timers: { run: () => void; cancelled: boolean }[] = [];
  let current = tab();
  const browser = {
    activeTabId: "tab_a" as string | null,
    capturePage: vi.fn(() => ({
      tabId: current.id,
      pageInstanceId: current.pageInstanceId,
      navigationEpoch: current.navigationEpoch,
      url: current.url ?? "",
      lifecycle: current.lifecycle,
      contents: {},
    })),
    setMorph: vi.fn(),
  };
  const morph = { automatic: vi.fn(() => "started" as const) };
  let api: unknown = ready;
  const auto = new AutoMorph({
    load: () => stored,
    save: (next) => {
      stored = next;
    },
    browser: browser as never,
    morph: morph as never,
    api: () => api as never,
    now: () => clock,
    timer: (run) => {
      const entry = { run, cancelled: false };
      timers.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
  });
  const show = (t = current) => {
    current = t;
    auto.observe({ tabs: [t] });
  };
  const flush = () => {
    for (const t of timers.splice(0)) if (!t.cancelled) t.run();
  };
  return {
    auto,
    morph,
    browser,
    show,
    flush,
    timers,
    stored: () => stored,
    tick: (ms: number) => {
      clock += ms;
    },
    setApi: (next: unknown) => {
      api = next;
    },
    setTab: (t: ReturnType<typeof tab>) => {
      current = t;
    },
  };
}
const site = { origin: "https://en.wikipedia.org", objective: "Key facts and sections" };
const allow = {
  type: "allow" as const,
  tabId: "tab_a",
  pageInstanceId: 1,
  navigationEpoch: 0,
  objective: site.objective,
};

describe("Auto Morph (AD-47)", () => {
  test("is off by default and does nothing before the user opts in", () => {
    const { auto, show, flush, morph, timers } = setup();
    expect(auto.current).toEqual({ enabled: false, sites: [] });
    show();
    flush();
    expect(timers).toHaveLength(0);
    expect(morph.automatic).not.toHaveBeenCalled();
    expect(() => auto.command(allow)).toThrow(/Turn on Auto Morph/);
  });

  test("allowing a site takes the origin from the live tab and spares the current document", () => {
    const { auto, show, flush, morph, stored } = setup();
    auto.command({ type: "enable", acknowledged: true });
    expect(auto.command(allow).sites).toEqual([site]);
    expect(stored().sites).toEqual([site]);
    show();
    flush();
    expect(morph.automatic).not.toHaveBeenCalled();
  });

  test("starts once per document after it settles, never on later snapshots or mutations", () => {
    const { show, flush, morph, timers } = setup({ enabled: true, sites: [site] });
    show();
    expect(timers).toHaveLength(1);
    show();
    show();
    expect(timers).toHaveLength(1);
    flush();
    expect(morph.automatic).toHaveBeenCalledExactlyOnceWith("tab_a", site.objective);
    // A DOM mutation produces more snapshots for the same document: nothing new.
    show();
    flush();
    expect(morph.automatic).toHaveBeenCalledOnce();
    expect(timers).toHaveLength(0);
  });

  test("leaving the page before it settles cancels the pending start", () => {
    const { show, flush, morph, timers, browser } = setup({ enabled: true, sites: [site] });
    show();
    show(tab({ id: "tab_b", url: "https://example.org/" }));
    browser.activeTabId = "tab_b";
    expect(timers[0]?.cancelled).toBe(true);
    flush();
    expect(morph.automatic).not.toHaveBeenCalled();
  });

  test.each([
    ["an origin that is not allowed", tab({ url: "https://news.ycombinator.com/" })],
    ["an http page", tab({ url: "http://en.wikipedia.org/wiki/Orchid" })],
    ["a loading page", tab({ lifecycle: "loading" })],
    ["a page already in Morph", tab({ viewMode: "morph" })],
    ["a private host", tab({ url: "https://localhost/wiki" })],
  ])("ignores %s", (_name, t) => {
    const { show, flush, morph, timers } = setup({
      enabled: true,
      sites: [site, { origin: "https://localhost", objective: "x" }],
    });
    show(t);
    flush();
    expect(timers).toHaveLength(0);
    expect(morph.automatic).not.toHaveBeenCalled();
  });

  test("waits for a ready API with a credential and no pause", () => {
    const { show, flush, morph, setApi } = setup({ enabled: true, sites: [site] });
    for (const api of [
      { state: "starting" },
      { ...ready, health: { ...ready.health, gatewayCredential: "missing" } },
      { ...ready, health: { ...ready.health, generationPaused: true } },
    ]) {
      setApi(api);
      show();
      flush();
    }
    expect(morph.automatic).not.toHaveBeenCalled();
    setApi(ready);
    show();
    flush();
    expect(morph.automatic).toHaveBeenCalledOnce();
  });

  test("caps automatic starts per origin interval and per session", () => {
    const { show, flush, morph, tick } = setup({ enabled: true, sites: [site] });
    for (let n = 1; n <= 5; n++) {
      show(tab({ pageInstanceId: n }));
      flush();
      if (n === 1) {
        // A second page within a minute on the same origin waits.
        show(tab({ pageInstanceId: 99 }));
        flush();
        expect(morph.automatic).toHaveBeenCalledOnce();
      }
      tick(autoMorphLimits.perOriginMs);
    }
    expect(morph.automatic).toHaveBeenCalledTimes(autoMorphLimits.perSession);
  });

  test("a valid result is shown without counting as a request", () => {
    const { show, flush, morph, auto } = setup({ enabled: true, sites: [site] });
    morph.automatic.mockReturnValue("reused" as never);
    show();
    flush();
    expect(auto.status.started).toBe(0);
  });

  test("a failed automatic request pauses Auto Morph until it is turned on again", () => {
    const { show, flush, morph, auto, tick } = setup({ enabled: true, sites: [site] });
    show();
    flush();
    auto.progress({ automatic: true, state: "failed" } as MorphEvent);
    expect(auto.status.paused).toBe(true);
    tick(autoMorphLimits.perOriginMs);
    show(tab({ pageInstanceId: 2 }));
    flush();
    expect(morph.automatic).toHaveBeenCalledOnce();
    auto.command({ type: "enable", acknowledged: true });
    show(tab({ pageInstanceId: 3 }));
    flush();
    expect(morph.automatic).toHaveBeenCalledTimes(2);
    // A cancellation or a manual failure does not pause it.
    auto.progress({ automatic: true, state: "cancelled" } as MorphEvent);
    auto.progress({ state: "failed" } as MorphEvent);
    expect(auto.status.paused).toBe(false);
  });

  test("turning it off cancels a pending start; removing a site stops its pages", () => {
    const { show, auto, timers, flush, morph } = setup({ enabled: true, sites: [site] });
    show();
    auto.command({ type: "disable" });
    expect(timers[0]?.cancelled).toBe(true);
    auto.command({ type: "enable", acknowledged: true });
    auto.command({ type: "remove", origin: site.origin });
    show(tab({ pageInstanceId: 4 }));
    flush();
    expect(morph.automatic).not.toHaveBeenCalled();
  });

  test("progress becomes visible only for the active tab", () => {
    const { auto, browser } = setup({ enabled: true, sites: [site] });
    auto.eligible("tab_a");
    auto.eligible("tab_b");
    expect(browser.setMorph).toHaveBeenCalledExactlyOnceWith("tab_a", true);
  });
});
