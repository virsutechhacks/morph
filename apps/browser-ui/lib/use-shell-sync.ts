"use client";

import { applyResolvedTheme } from "@morph/design-system";
import { useEffect } from "react";
import { getBridge } from "./bridge";
import { updatePreferences, useShell } from "./store";

/** Subscribes the presentation store to main's authoritative state and native menu commands. */
export function useShellSync(): void {
  useEffect(() => {
    const bridge = getBridge();
    const store = useShell.getState();
    if (!bridge) {
      store.setConnection({ connected: false });
      return;
    }
    let active = true;
    void Promise.all([
      bridge.browser.getState(),
      bridge.preferences.get(),
      bridge.theme.get(),
      bridge.app.getInfo(),
      bridge.api.getState(),
    ]).then(([snapshot, prefs, theme, info, api]) => {
      if (!active) return;
      if (snapshot.ok) store.receiveSnapshot(snapshot.value);
      if (prefs.ok) store.setPreferences(prefs.value);
      if (theme.ok) {
        store.setTheme(theme.value);
        applyResolvedTheme(theme.value.resolved);
      }
      store.setConnection({
        connected: snapshot.ok,
        appInfo: info.ok ? info.value : null,
        api: api.ok ? api.value : null,
      });
    });
    const offs = [
      bridge.browser.onStateChanged((snapshot) => useShell.getState().receiveSnapshot(snapshot)),
      bridge.preferences.onChanged((prefs) => useShell.getState().setPreferences(prefs)),
      bridge.theme.onChanged((theme) => {
        useShell.getState().setTheme(theme);
        applyResolvedTheme(theme.resolved);
      }),
      bridge.api.onStateChanged((api) => useShell.getState().setConnection({ api })),
      bridge.ui.onCommand(({ command, spaceId }) => {
        const s = useShell.getState();
        switch (command) {
          case "open-palette":
            s.openOverlay({ kind: "palette", mode: "current" });
            break;
          case "open-palette-new-tab":
            s.openOverlay({ kind: "palette", mode: "new-tab" });
            break;
          case "focus-address":
            s.closeOverlay();
            s.focusAddress();
            break;
          case "toggle-sidebar":
            toggleSidebar();
            break;
          case "open-settings":
            s.openOverlay({ kind: "settings", section: "general" });
            break;
          case "rename-space":
            s.setRenamingSpace(spaceId ?? s.snapshot?.activeSpaceId ?? null);
            break;
        }
      }),
    ];
    return () => {
      active = false;
      for (const off of offs) off();
    };
  }, []);

  // Coordinate native-view layering: any shell overlay detaches the website view (DESIGN.md §6).
  useEffect(
    () =>
      useShell.subscribe((state, previous) => {
        if (state.overlay?.kind === previous.overlay?.kind) return;
        void getBridge()?.view.setOverlays(state.overlay ? [state.overlay.kind] : []);
      }),
    [],
  );

  // ⌘K is page-first in main's menu; the trusted shell handles it whenever it has focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        const s = useShell.getState();
        if (s.overlay?.kind === "palette") s.closeOverlay();
        else s.openOverlay({ kind: "palette", mode: "current" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export const NARROW_WINDOW = 900;

export function toggleSidebar(): void {
  const s = useShell.getState();
  const narrow = typeof window !== "undefined" && window.innerWidth < NARROW_WINDOW;
  if (narrow) {
    s.setSidebarPeek(!s.sidebarPeek);
    return;
  }
  void updatePreferences({ sidebar: { collapsed: !(s.preferences?.sidebar.collapsed ?? false) } });
}
