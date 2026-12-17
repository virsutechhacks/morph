import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserModel, serializeSession } from "@morph/browser-core";
import { defaultBrowserPreferences } from "@morph/contracts";
import { describe, expect, test, vi } from "vitest";

vi.mock("electron", () => ({ nativeTheme: { themeSource: "system", shouldUseDarkColors: false } }));
const { JsonPreferencesRepository, mergePreferences } = await import("./preferences.js");
const { JsonBrowserSessionRepository } = await import("./browser/session-store.js");

const dir = () => mkdtempSync(join(tmpdir(), "morph-unit-"));

describe("preferences repository", () => {
  test("migrates the v1 theme-only file", () => {
    const path = join(dir(), "preferences.json");
    writeFileSync(path, JSON.stringify({ version: 1, theme: "dark" }));
    const repo = new JsonPreferencesRepository(path);
    expect(repo.load()).toEqual({ theme: "dark", browser: defaultBrowserPreferences });
    repo.save(repo.load());
    expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(2);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  test("quarantines corrupt files and falls back to defaults", () => {
    const path = join(dir(), "preferences.json");
    writeFileSync(path, "{not json");
    expect(new JsonPreferencesRepository(path).load().theme).toBe("system");
    expect(existsSync(`${path}.corrupt`)).toBe(true);
  });

  test("patches are validated", () => {
    expect(
      mergePreferences(defaultBrowserPreferences, { sidebar: { width: 300 } }).sidebar,
    ).toEqual({
      width: 300,
      collapsed: false,
    });
    expect(() =>
      mergePreferences(defaultBrowserPreferences, { sidebar: { width: 5000 } }),
    ).toThrow();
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
