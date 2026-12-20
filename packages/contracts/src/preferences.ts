import { z } from "zod";
import { spaceIdSchema } from "./browser.js";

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

/** Stored widths stay valid across versions; the shell offers 210–320 px (P14E). */
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 340;
export const SIDEBAR_DEFAULT_WIDTH = 244;
export const SIDEBAR_RESIZE_MIN = 210;
export const SIDEBAR_RESIZE_MAX = 320;

/**
 * Per-space appearance (P14E). Purely visual: a space's palette tints the trusted chrome only. It
 * is not a browser profile and never changes cookies, sessions, pages or generated content.
 */
export const spacePalettes = [
  "mist",
  "lavender",
  "sage",
  "ocean",
  "sand",
  "rose",
  "graphite",
] as const;
export const spacePaletteSchema = z.enum([...spacePalettes, "custom"]);
export type SpacePalette = z.infer<typeof spacePaletteSchema>;
export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const spaceAppearanceSchema = z
  .strictObject({
    palette: spacePaletteSchema,
    /** The chosen colour when the palette is custom. */
    custom: hexColorSchema.nullable(),
    /** A subtle two-colour chrome gradient instead of a solid tint. Never animated. */
    gradient: z.boolean(),
    /** Tint strength, 0 (neutral chrome) to 100. */
    intensity: z.number().int().min(0).max(100),
  })
  .refine((a) => a.palette !== "custom" || a.custom !== null, "A custom palette needs a colour");
export type SpaceAppearance = z.infer<typeof spaceAppearanceSchema>;
export const MAX_SPACE_APPEARANCES = 32;
export const spaceAppearancesSchema = z
  .record(spaceIdSchema, spaceAppearanceSchema)
  .refine((r) => Object.keys(r).length <= MAX_SPACE_APPEARANCES, "Too many space appearances");
/** A space that never chose an appearance gets a palette by its position, at gentle intensity. */
export function defaultSpaceAppearance(index: number): SpaceAppearance {
  return {
    palette: spacePalettes[Math.abs(index) % spacePalettes.length] ?? "mist",
    custom: null,
    gradient: false,
    intensity: 55,
  };
}

/** Browser preferences owned by main (AD-34: interim JSON, SQLite `preferences` later). */
export const browserPreferencesSchema = z.object({
  sidebar: z.object({
    width: z.number().int().min(SIDEBAR_MIN_WIDTH).max(SIDEBAR_MAX_WIDTH),
    collapsed: z.boolean(),
  }),
  search: z.object({ engine: searchEngineSchema }),
  /** restore: reopen all tabs. organization: keep spaces, favorites and pinned tabs only. */
  startup: z.object({ restore: z.enum(["all", "organization"]) }),
  /** Explicit per-space appearance choices; spaces absent here use `defaultSpaceAppearance`. */
  appearance: z.object({ spaces: spaceAppearancesSchema }),
  /**
   * Morph's Gateway disclosure (P14E, owner decision): acknowledged once, then Morph starts
   * without asking. Revocable in Settings. Auto Morph keeps its own separate opt-in (AD-47).
   */
  morph: z.object({ disclosureAcknowledged: z.boolean() }),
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
  appearance: { spaces: {} },
  morph: { disclosureAcknowledged: false },
};

/** Partial update; each present section replaces fields individually. */
export const browserPreferencesPatchSchema = z
  .object({
    sidebar: browserPreferencesSchema.shape.sidebar.partial(),
    search: browserPreferencesSchema.shape.search.partial(),
    startup: browserPreferencesSchema.shape.startup.partial(),
    /** `spaces` replaces the whole map; the shell sends it pruned to existing spaces. */
    appearance: browserPreferencesSchema.shape.appearance.partial(),
    morph: browserPreferencesSchema.shape.morph.partial(),
  })
  .partial();
export type BrowserPreferencesPatch = z.infer<typeof browserPreferencesPatchSchema>;
