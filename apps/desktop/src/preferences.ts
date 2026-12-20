import type { PreferencesRepository, StoredPreferences } from "@morph/browser-core";
import {
  type AutoMorphPreferences,
  autoMorphPreferencesSchema,
  type BrowserPreferences,
  type BrowserPreferencesPatch,
  browserPreferencesPatchSchema,
  browserPreferencesSchema,
  defaultAutoMorphPreferences,
  defaultBrowserPreferences,
  type ThemePreference,
  type ThemeState,
  themePreferenceSchema,
} from "@morph/contracts";
import { nativeTheme } from "electron";
import { z } from "zod";
import { JsonFile } from "./json-file.js";

const v1Schema = z.object({ version: z.literal(1), theme: themePreferenceSchema });
/** v2 predates P14E: its browser section has exactly these three groups. */
const v2Schema = z.object({
  version: z.literal(2),
  theme: themePreferenceSchema,
  browser: browserPreferencesSchema.pick({ sidebar: true, search: true, startup: true }),
});
/** v3 stores explicit choices only (AD-37). Auto Morph is optional and absent means off (AD-47). */
const v3Schema = z.object({
  version: z.literal(3),
  theme: themePreferenceSchema,
  browser: browserPreferencesPatchSchema,
  autoMorph: autoMorphPreferencesSchema.optional(),
});

/**
 * JSON implementation of the preferences port. Migrations: v1 (theme only) had no browser
 * choices; every v2 browser value is retained as an explicit choice, because v2 cannot tell an
 * inherited default from a selection (AD-37: existing preferences are kept).
 */
export class JsonPreferencesRepository implements PreferencesRepository {
  private readonly file: JsonFile;
  constructor(path: string) {
    this.file = new JsonFile(path);
  }

  load(): StoredPreferences {
    const raw = this.file.read();
    const v3 = v3Schema.safeParse(raw);
    if (v3.success)
      return {
        theme: v3.data.theme,
        browser: v3.data.browser,
        ...(v3.data.autoMorph ? { autoMorph: v3.data.autoMorph } : {}),
      };
    const v2 = v2Schema.safeParse(raw);
    if (v2.success) return { theme: v2.data.theme, browser: v2.data.browser };
    const v1 = v1Schema.safeParse(raw);
    if (v1.success) return { theme: v1.data.theme, browser: {} };
    if (raw !== null) this.file.quarantine();
    return { theme: "system", browser: {} };
  }

  save(value: StoredPreferences): void {
    this.file.write({
      version: 3,
      theme: value.theme,
      browser: value.browser,
      ...(value.autoMorph ? { autoMorph: value.autoMorph } : {}),
    });
  }
}

/** Applies a validated patch on top of complete preferences. */
export function mergePreferences(
  current: BrowserPreferences,
  patch: BrowserPreferencesPatch,
): BrowserPreferences {
  return browserPreferencesSchema.parse({
    sidebar: { ...current.sidebar, ...patch.sidebar },
    search: { ...current.search, ...patch.search },
    startup: { ...current.startup, ...patch.startup },
    appearance: { spaces: patch.appearance?.spaces ?? current.appearance.spaces },
    morph: { ...current.morph, ...patch.morph },
  });
}

/** Records a new explicit choice on top of earlier ones. Absent fields stay unchosen. */
export function combineChoices(
  chosen: BrowserPreferencesPatch,
  patch: BrowserPreferencesPatch,
): BrowserPreferencesPatch {
  const section = <T extends object>(a: T | undefined, b: T | undefined) => {
    const merged = Object.fromEntries(
      Object.entries({ ...a, ...b }).filter(([, value]) => value !== undefined),
    );
    return Object.keys(merged).length > 0 ? (merged as T) : undefined;
  };
  return browserPreferencesPatchSchema.parse({
    sidebar: section(chosen.sidebar, patch.sidebar),
    search: section(chosen.search, patch.search),
    startup: section(chosen.startup, patch.startup),
    appearance: section(chosen.appearance, patch.appearance),
    morph: section(chosen.morph, patch.morph),
  });
}

/** Main-owned preferences. The renderer mirrors them through validated IPC. */
export class PreferencesService {
  private stored: StoredPreferences;
  private effective: BrowserPreferences;
  private readonly listeners = new Set<(prefs: BrowserPreferences) => void>();

  constructor(private readonly repository: PreferencesRepository) {
    this.stored = repository.load();
    this.effective = mergePreferences(defaultBrowserPreferences, this.stored.browser);
  }

  /** Effective settings: explicit choices over current defaults. */
  get browser(): BrowserPreferences {
    return this.effective;
  }

  get themeState(): ThemeState {
    return {
      preference: nativeTheme.themeSource,
      resolved: nativeTheme.shouldUseDarkColors ? "dark" : "light",
    };
  }

  applyStoredTheme(): void {
    nativeTheme.themeSource = this.stored.theme;
  }

  setTheme(theme: ThemePreference): ThemeState {
    this.stored = { ...this.stored, theme };
    this.repository.save(this.stored);
    nativeTheme.themeSource = theme;
    return this.themeState;
  }

  /** Records the patch as explicit choices. Throws (and changes nothing) when it is invalid. */
  patchBrowser(patch: BrowserPreferencesPatch): BrowserPreferences {
    const browser = combineChoices(this.stored.browser, patch);
    const effective = mergePreferences(defaultBrowserPreferences, browser);
    this.stored = { ...this.stored, browser };
    this.effective = effective;
    this.repository.save(this.stored);
    for (const listener of this.listeners) listener(effective);
    return effective;
  }

  /** Auto Morph choices; off with no sites until the user opts in. */
  get autoMorph(): AutoMorphPreferences {
    return this.stored.autoMorph ?? defaultAutoMorphPreferences;
  }

  setAutoMorph(autoMorph: AutoMorphPreferences): void {
    this.stored = { ...this.stored, autoMorph: autoMorphPreferencesSchema.parse(autoMorph) };
    this.repository.save(this.stored);
  }

  onBrowserChanged(listener: (prefs: BrowserPreferences) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}
