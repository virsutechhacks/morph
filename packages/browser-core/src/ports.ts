import type { BrowserPreferencesPatch, ThemePreference } from "@morph/contracts";
import type { PersistedSession } from "./session.js";

/**
 * Persistence ports (AD-34). The desktop app implements them with validated JSON files today;
 * packages/persistence replaces the implementation with SQLite repositories without changing
 * callers.
 */
/**
 * What preferences persist: the theme and only the browser settings the user explicitly chose.
 * Unchosen settings follow `defaultBrowserPreferences`, so a changed default reaches them (AD-37).
 */
export interface StoredPreferences {
  theme: ThemePreference;
  browser: BrowserPreferencesPatch;
}

export interface PreferencesRepository {
  load(): StoredPreferences;
  save(value: StoredPreferences): void;
}

export interface BrowserSessionRepository {
  load(): PersistedSession | null;
  save(session: PersistedSession): void;
}
