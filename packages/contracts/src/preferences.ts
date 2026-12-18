import { z } from "zod";

export const themePreferenceSchema = z.enum(["system", "light", "dark"]);
export type ThemePreference = z.infer<typeof themePreferenceSchema>;

export const resolvedThemeSchema = z.enum(["light", "dark"]);
export type ResolvedTheme = z.infer<typeof resolvedThemeSchema>;

export const themeStateSchema = z.object({
  preference: themePreferenceSchema,
  resolved: resolvedThemeSchema,
});
export type ThemeState = z.infer<typeof themeStateSchema>;

export const searchEngineSchema = z.enum(["duckduckgo", "google", "bing", "brave"]);
export type SearchEngine = z.infer<typeof searchEngineSchema>;

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 340;
export const SIDEBAR_DEFAULT_WIDTH = 248;

/** Browser preferences owned by main (AD-34: interim JSON, SQLite `preferences` later). */
export const browserPreferencesSchema = z.object({
  sidebar: z.object({
    width: z.number().int().min(SIDEBAR_MIN_WIDTH).max(SIDEBAR_MAX_WIDTH),
    collapsed: z.boolean(),
  }),
  search: z.object({ engine: searchEngineSchema }),
  /** restore: reopen all tabs. organization: keep spaces, favorites and pinned tabs only. */
  startup: z.object({ restore: z.enum(["all", "organization"]) }),
});
export type BrowserPreferences = z.infer<typeof browserPreferencesSchema>;

/**
 * Defaults for every setting the user has not explicitly chosen. Stored preferences hold explicit
 * choices only, so changing a default here reaches everyone who never chose (AD-37).
 */
export const defaultBrowserPreferences: BrowserPreferences = {
  sidebar: { width: SIDEBAR_DEFAULT_WIDTH, collapsed: false },
  search: { engine: "google" },
  startup: { restore: "all" },
};

/** Partial update; each present section replaces fields individually. */
export const browserPreferencesPatchSchema = z
  .object({
    sidebar: browserPreferencesSchema.shape.sidebar.partial(),
    search: browserPreferencesSchema.shape.search.partial(),
    startup: browserPreferencesSchema.shape.startup.partial(),
  })
  .partial();
export type BrowserPreferencesPatch = z.infer<typeof browserPreferencesPatchSchema>;
