import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ThemePreference, type ThemeState, themePreferenceSchema } from "@morph/contracts";
import { app, nativeTheme } from "electron";
import { z } from "zod";

/**
 * Theme preference persistence foundation. Main owns the value (renderer mirrors it).
 * Stored as a validated JSON file until packages/persistence provides the SQLite
 * `preferences` repository (OPEN_ITEMS C8).
 */
const fileSchema = z.object({ version: z.literal(1), theme: themePreferenceSchema });
const file = () => join(app.getPath("userData"), "preferences.json");

export function loadThemePreference(): ThemePreference {
  try {
    if (!existsSync(file())) return "system";
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file(), "utf8")));
    return parsed.success ? parsed.data.theme : "system";
  } catch {
    return "system";
  }
}

export function saveThemePreference(theme: ThemePreference): void {
  const tmp = `${file()}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, theme }), { mode: 0o600 });
  renameSync(tmp, file());
}

export function applyThemePreference(theme: ThemePreference): ThemeState {
  nativeTheme.themeSource = theme;
  return currentThemeState();
}

export function currentThemeState(): ThemeState {
  return {
    preference: nativeTheme.themeSource,
    resolved: nativeTheme.shouldUseDarkColors ? "dark" : "light",
  };
}
