import type { PreferencesRepository } from "@morph/browser-core";
import {
  type BrowserPreferences,
  type BrowserPreferencesPatch,
  browserPreferencesSchema,
  defaultBrowserPreferences,
  type ThemePreference,
  type ThemeState,
  themePreferenceSchema,
} from "@morph/contracts";
import { nativeTheme } from "electron";
import { z } from "zod";
import { JsonFile } from "./json-file.js";

const v1Schema = z.object({ version: z.literal(1), theme: themePreferenceSchema });
const v2Schema = z.object({
  version: z.literal(2),
  theme: themePreferenceSchema,
  browser: browserPreferencesSchema,
});

type Stored = { theme: ThemePreference; browser: BrowserPreferences };

/** JSON implementation of the preferences port, with v1 (theme only) to v2 migration. */
export class JsonPreferencesRepository implements PreferencesRepository {
  private readonly file: JsonFile;
  constructor(path: string) {
    this.file = new JsonFile(path);
  }

  load(): Stored {
    const raw = this.file.read();
    const v2 = v2Schema.safeParse(raw);
    if (v2.success) return { theme: v2.data.theme, browser: v2.data.browser };
    const v1 = v1Schema.safeParse(raw);
    if (v1.success)
      return { theme: v1.data.theme, browser: structuredClone(defaultBrowserPreferences) };
    if (raw !== null) this.file.quarantine();
    return { theme: "system", browser: structuredClone(defaultBrowserPreferences) };
  }

  save(value: Stored): void {
    this.file.write({ version: 2, theme: value.theme, browser: value.browser });
  }
}

export function mergePreferences(
  current: BrowserPreferences,
  patch: BrowserPreferencesPatch,
): BrowserPreferences {
  return browserPreferencesSchema.parse({
    sidebar: { ...current.sidebar, ...patch.sidebar },
    search: { ...current.search, ...patch.search },
    startup: { ...current.startup, ...patch.startup },
  });
}

/** Main-owned preferences. The renderer mirrors them through validated IPC. */
export class PreferencesService {
  private value: Stored;
  private readonly listeners = new Set<(prefs: BrowserPreferences) => void>();

  constructor(private readonly repository: PreferencesRepository) {
    this.value = repository.load();
  }

  get browser(): BrowserPreferences {
    return this.value.browser;
  }

  get themeState(): ThemeState {
    return {
      preference: nativeTheme.themeSource,
      resolved: nativeTheme.shouldUseDarkColors ? "dark" : "light",
    };
  }

  applyStoredTheme(): void {
    nativeTheme.themeSource = this.value.theme;
  }

  setTheme(theme: ThemePreference): ThemeState {
    this.value = { ...this.value, theme };
    this.repository.save(this.value);
    nativeTheme.themeSource = theme;
    return this.themeState;
  }

  patchBrowser(patch: BrowserPreferencesPatch): BrowserPreferences {
    this.value = { ...this.value, browser: mergePreferences(this.value.browser, patch) };
    this.repository.save(this.value);
    for (const listener of this.listeners) listener(this.value.browser);
    return this.value.browser;
  }

  onBrowserChanged(listener: (prefs: BrowserPreferences) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}
