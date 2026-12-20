import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserModel, serializeSession } from "@morph/browser-core";
import { defaultBrowserPreferences } from "@morph/contracts";
import { describe, expect, test, vi } from "vitest";

vi.mock("electron", () => ({ nativeTheme: { themeSource: "system", shouldUseDarkColors: false } }));
const { JsonPreferencesRepository, PreferencesService, combineChoices, mergePreferences } =
  await import("./preferences.js");
const { JsonBrowserSessionRepository } = await import("./browser/session-store.js");

const dir = () => mkdtempSync(join(tmpdir(), "morph-unit-"));
const stored = (path: string) => JSON.parse(readFileSync(path, "utf8"));

describe("preferences repository", () => {
  test("migrates the v1 theme-only file without inventing browser choices", () => {
    const path = join(dir(), "preferences.json");
    writeFileSync(path, JSON.stringify({ version: 1, theme: "dark" }));
    const repo = new JsonPreferencesRepository(path);
    expect(repo.load()).toEqual({ theme: "dark", browser: {} });
    repo.save(repo.load());
    expect(stored(path)).toEqual({ version: 3, theme: "dark", browser: {} });
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  test("retains every v2 browser value, including the old DuckDuckGo default", () => {
    const path = join(dir(), "preferences.json");
    const v2Browser = {
      sidebar: { width: 280, collapsed: true },
      search: { engine: "duckduckgo" },
      startup: { restore: "organization" },
    };
    writeFileSync(path, JSON.stringify({ version: 2, theme: "light", browser: v2Browser }));
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    // P14E sections the v2 file never had come from the defaults.
    expect(service.browser).toEqual({
      ...v2Browser,
      appearance: defaultBrowserPreferences.appearance,
      morph: defaultBrowserPreferences.morph,
    });
  });

  test("new profiles default to Google and persist only explicit choices", () => {
    const path = join(dir(), "preferences.json");
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    expect(service.browser).toEqual(defaultBrowserPreferences);
    expect(service.browser.search.engine).toBe("google");
    service.patchBrowser({ sidebar: { width: 300 } });
    expect(stored(path).browser).toEqual({ sidebar: { width: 300 } });
    // A later default change still reaches the engine the user never chose.
    expect(new PreferencesService(new JsonPreferencesRepository(path)).browser.search).toEqual(
      defaultBrowserPreferences.search,
    );
  });

  test("an explicit selection survives, even when it equals the default", () => {
    const path = join(dir(), "preferences.json");
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    service.patchBrowser({ search: { engine: "bing" } });
    service.patchBrowser({ search: { engine: "google" } });
    expect(stored(path).browser).toEqual({ search: { engine: "google" } });
    expect(
      combineChoices({ search: { engine: "brave" } }, { sidebar: { collapsed: true } }),
    ).toEqual({ search: { engine: "brave" }, sidebar: { collapsed: true } });
  });

  test("P14E: a v3 file from before Phase 14E loads with safe appearance and notice defaults", () => {
    const path = join(dir(), "preferences.json");
    writeFileSync(
      path,
      JSON.stringify({ version: 3, theme: "dark", browser: { sidebar: { width: 300 } } }),
    );
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    expect(service.browser.appearance).toEqual({ spaces: {} });
    expect(service.browser.morph).toEqual({ disclosureAcknowledged: false });
    expect(service.browser.sidebar.width).toBe(300);
  });

  test("P14E: space appearance is stored as one bounded, validated map", () => {
    const path = join(dir(), "preferences.json");
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    const sage = { palette: "sage", custom: null, gradient: true, intensity: 70 } as const;
    service.patchBrowser({ appearance: { spaces: { space_abcdef1: sage } } });
    service.patchBrowser({ morph: { disclosureAcknowledged: true } });
    expect(stored(path).browser).toEqual({
      appearance: { spaces: { space_abcdef1: sage } },
      morph: { disclosureAcknowledged: true },
    });
    // The map is replaced as a whole, so pruned spaces disappear.
    service.patchBrowser({ appearance: { spaces: {} } });
    expect(service.browser.appearance.spaces).toEqual({});
    const custom = {
      palette: "custom",
      custom: "#7B61FF",
      gradient: false,
      intensity: 40,
    } as const;
    service.patchBrowser({ appearance: { spaces: { space_abcdef1: custom } } });
    expect(service.browser.appearance.spaces.space_abcdef1).toEqual(custom);
    for (const bad of [
      { palette: "custom", custom: null, gradient: false, intensity: 40 },
      { palette: "custom", custom: "#12345", gradient: false, intensity: 40 },
      { palette: "sage", custom: null, gradient: false, intensity: -1 },
    ])
      expect(() =>
        service.patchBrowser({ appearance: { spaces: { space_abcdef1: bad as never } } }),
      ).toThrow();
    const many = Object.fromEntries(
      Array.from({ length: 33 }, (_, i) => [`space_${String(i).padStart(6, "0")}`, sage]),
    );
    expect(() => service.patchBrowser({ appearance: { spaces: many } })).toThrow();
    expect(service.browser.appearance.spaces.space_abcdef1).toEqual(custom);
  });

  test("quarantines corrupt files and falls back to defaults", () => {
    const path = join(dir(), "preferences.json");
    writeFileSync(path, "{not json");
    expect(new JsonPreferencesRepository(path).load()).toEqual({ theme: "system", browser: {} });
    expect(existsSync(`${path}.corrupt`)).toBe(true);
  });

  test("invalid patches are rejected without changing stored choices", () => {
    expect(
      mergePreferences(defaultBrowserPreferences, { sidebar: { width: 300 } }).sidebar,
    ).toEqual({ width: 300, collapsed: false });
    const path = join(dir(), "preferences.json");
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    expect(() => service.patchBrowser({ sidebar: { width: 5000 } })).toThrow();
    expect(existsSync(path)).toBe(false);
    expect(service.browser).toEqual(defaultBrowserPreferences);
  });
});

describe("browser session repository", () => {
  test("round-trips metadata and rejects tampered files", () => {
    const path = join(dir(), "browser-session.json");
    const repo = new JsonBrowserSessionRepository(path);
    expect(repo.load()).toBeNull();
    const model = new BrowserModel();
    model.createTab({ url: "https://example.com/", title: "Example" });
    repo.save(serializeSession(model));
    expect(repo.load()?.spaces[0]?.tabs[0]).toMatchObject({
      url: "https://example.com/",
      title: "Example",
    });
    writeFileSync(
      path,
      JSON.stringify({ version: 1, activeSpaceId: "space_x", spaces: [{ id: "bad" }] }),
    );
    expect(repo.load()).toBeNull();
    expect(existsSync(`${path}.corrupt`)).toBe(true);
  });
});

describe("Auto Morph preferences (AD-47)", () => {
  test("are off until chosen, persist explicit choices and survive a reload", () => {
    const path = join(dir(), "preferences.json");
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    expect(service.autoMorph).toEqual({ enabled: false, sites: [] });
    const choice = {
      enabled: true,
      sites: [{ origin: "https://en.wikipedia.org", objective: "Key facts" }],
    };
    service.setAutoMorph(choice);
    expect(stored(path).autoMorph).toEqual(choice);
    expect(new PreferencesService(new JsonPreferencesRepository(path)).autoMorph).toEqual(choice);
    expect(() =>
      service.setAutoMorph({ enabled: true, sites: [{ origin: "http://x", objective: "y" }] }),
    ).toThrow();
  });

  test("a v3 file without Auto Morph loads as off and keeps browser choices", () => {
    const path = join(dir(), "preferences.json");
    writeFileSync(
      path,
      JSON.stringify({ version: 3, theme: "dark", browser: { search: { engine: "bing" } } }),
    );
    const service = new PreferencesService(new JsonPreferencesRepository(path));
    expect(service.autoMorph.enabled).toBe(false);
    expect(service.browser.search.engine).toBe("bing");
  });
});
