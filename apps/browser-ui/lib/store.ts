"use client";

import type {
  ApiConnectionState,
  AppInfo,
  AutoMorphCommand,
  AutoMorphPreferences,
  BrowserCommand,
  BrowserCommandResult,
  BrowserPreferences,
  BrowserPreferencesPatch,
  BrowserSnapshot,
  SpaceAppearance,
  SpaceSnapshot,
  TabSnapshot,
  ThemePreference,
  ThemeState,
} from "@morph/contracts";
import { create } from "zustand";
import { getBridge } from "./bridge";

export type PaletteMode = "current" | "new-tab";
export type SettingsSection =
  | "general"
  | "appearance"
  | "search"
  | "sidebar"
  | "morph"
  | "connection"
  | "privacy"
  | "shortcuts"
  | "about";
export type Overlay =
  | { kind: "palette"; mode: PaletteMode }
  | { kind: "settings"; section: SettingsSection }
  | { kind: "appearance"; spaceId: string };
/** A Morph generation in progress for a tab: the toolbar offers compact cancellation. */
export interface MorphActivity {
  generationId: string;
  pageInstanceId: number;
  navigationEpoch: number;
}

/**
 * Presentation store. Browser state is a read-only mirror of Electron main's snapshots
 * (BOUNDARIES.md invariant): it changes only when main publishes a newer revision. Local state
 * here is limited to overlays, focus requests and transient messages.
 */
interface ShellState {
  connected: boolean | null;
  snapshot: BrowserSnapshot | null;
  preferences: BrowserPreferences | null;
  /** Mirror of main's Auto Morph choices (AD-47). Off with no sites until the user opts in. */
  autoMorph: AutoMorphPreferences | null;
  theme: ThemeState | null;
  appInfo: AppInfo | null;
  api: ApiConnectionState | null;
  overlay: Overlay | null;
  /** Still frame of the detached page shown beneath an overlay; memory only. */
  backdrop: string | null;
  addressFocusNonce: number;
  renamingSpaceId: string | null;
  sidebarPeek: boolean;
  message: string | null;
  /** Development builds only: the page graph inspector is docked beside the canvas. */
  inspectorOpen: boolean;
  /** Unsaved appearance shown while the appearance popover is open (P14E). Memory only. */
  appearancePreview: { spaceId: string; appearance: SpaceAppearance } | null;
  /** Busy Morph generations by tab id, reported by each Morph view. */
  morphActivity: Record<string, MorphActivity>;
  /** Incremented to ask the active Morph view to open its refinement composer. */
  refineNonce: number;

  receiveSnapshot(snapshot: BrowserSnapshot): void;
  setPreferences(preferences: BrowserPreferences): void;
  setAutoMorph(autoMorph: AutoMorphPreferences): void;
  setTheme(theme: ThemeState): void;
  setConnection(state: Partial<Pick<ShellState, "connected" | "appInfo" | "api">>): void;
  openOverlay(overlay: Overlay): void;
  closeOverlay(): void;
  setBackdrop(backdrop: string | null): void;
  focusAddress(): void;
  setRenamingSpace(spaceId: string | null): void;
  setSidebarPeek(peek: boolean): void;
  showMessage(message: string | null): void;
  toggleInspector(): void;
  setAppearancePreview(preview: ShellState["appearancePreview"]): void;
  setMorphActivity(tabId: string, activity: MorphActivity | null): void;
  requestRefine(): void;
}

export const useShell = create<ShellState>()((set, get) => ({
  connected: null,
  snapshot: null,
  preferences: null,
  autoMorph: null,
  theme: null,
  appInfo: null,
  api: null,
  overlay: null,
  backdrop: null,
  addressFocusNonce: 0,
  renamingSpaceId: null,
  sidebarPeek: false,
  message: null,
  inspectorOpen: false,
  appearancePreview: null,
  morphActivity: {},
  refineNonce: 0,

  receiveSnapshot(snapshot) {
    const current = get().snapshot;
    if (current && snapshot.revision < current.revision) return;
    set({ snapshot });
  },
  setPreferences: (preferences) => set({ preferences }),
  setAutoMorph: (autoMorph) => set({ autoMorph }),
  setTheme: (theme) => set({ theme }),
  setConnection: (state) => set(state),
  openOverlay: (overlay) => set({ overlay }),
  toggleInspector() {
    // The inspector exists only in development builds.
    if (get().appInfo?.packaged !== false) return set({ inspectorOpen: false });
    set({ inspectorOpen: !get().inspectorOpen });
  },
  closeOverlay: () => set({ overlay: null }),
  setBackdrop: (backdrop) => set({ backdrop }),
  focusAddress: () => set((s) => ({ addressFocusNonce: s.addressFocusNonce + 1 })),
  setRenamingSpace: (renamingSpaceId) => set({ renamingSpaceId }),
  setSidebarPeek: (sidebarPeek) => set({ sidebarPeek }),
  showMessage: (message) => set({ message }),
  setAppearancePreview: (appearancePreview) => set({ appearancePreview }),
  setMorphActivity(tabId, activity) {
    const current = get().morphActivity;
    if (!activity && !(tabId in current)) return;
    const next = { ...current };
    if (activity) next[tabId] = activity;
    else delete next[tabId];
    set({ morphActivity: next });
  },
  requestRefine: () => set((s) => ({ refineNonce: s.refineNonce + 1 })),
}));

/** Sends a command to main and reports a rejection to the user; main remains the authority. */
export async function runCommand(command: BrowserCommand): Promise<BrowserCommandResult | null> {
  const bridge = getBridge();
  if (!bridge) return null;
  const result = await bridge.browser.execute(command);
  if (!result.ok) {
    useShell.getState().showMessage(result.error.message);
    return null;
  }
  return result.value;
}

export async function updatePreferences(patch: BrowserPreferencesPatch): Promise<void> {
  const result = await getBridge()?.preferences.set(patch);
  if (result?.ok) useShell.getState().setPreferences(result.value);
}

/** Main validates every Auto Morph change; a rejection is shown, never assumed to succeed. */
export async function autoMorphCommand(command: AutoMorphCommand): Promise<boolean> {
  const result = await getBridge()?.autoMorph.command(command);
  if (result?.ok) {
    useShell.getState().setAutoMorph(result.value);
    return true;
  }
  useShell.getState().showMessage(result?.error.message ?? "Desktop unavailable.");
  return false;
}

export async function setThemePreference(preference: ThemePreference): Promise<void> {
  const result = await getBridge()?.theme.set(preference);
  if (result?.ok) useShell.getState().setTheme(result.value);
}

export function activeSpace(snapshot: BrowserSnapshot | null): SpaceSnapshot | null {
  return snapshot?.spaces.find((s) => s.id === snapshot.activeSpaceId) ?? null;
}

export function tabsById(snapshot: BrowserSnapshot | null): Map<string, TabSnapshot> {
  return new Map((snapshot?.tabs ?? []).map((t) => [t.id, t]));
}

export function activeTab(snapshot: BrowserSnapshot | null): TabSnapshot | null {
  const space = activeSpace(snapshot);
  if (!space?.activeTabId) return null;
  return snapshot?.tabs.find((t) => t.id === space.activeTabId) ?? null;
}
