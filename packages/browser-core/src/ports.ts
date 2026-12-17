import type { BrowserPreferences, ThemePreference } from "@morph/contracts";
import type { PersistedSession } from "./session.js";

/**
 * Persistence ports (AD-34). The desktop app implements them with validated JSON files today;
 * packages/persistence replaces the implementation with SQLite repositories without changing
 * callers.
 */
export interface PreferencesRepository {
  load(): { theme: ThemePreference; browser: BrowserPreferences };
  save(value: { theme: ThemePreference; browser: BrowserPreferences }): void;
}

export interface BrowserSessionRepository {
  load(): PersistedSession | null;
  save(session: PersistedSession): void;
}
