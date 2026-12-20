"use client";

import type { ShellOverlay } from "@morph/contracts";
import { applyResolvedTheme } from "@morph/design-system";
import { useEffect } from "react";
import { getBridge } from "./bridge";
import { activeTab, updatePreferences, useShell } from "./store";
import { useWorkspaces } from "./workspaces";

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
      bridge.workspace.list(),
      bridge.autoMorph.get(),
    ]).then(([snapshot, prefs, theme, info, api, workspaces, autoMorph]) => {
      if (!active) return;
      if (autoMorph.ok) store.setAutoMorph(autoMorph.value);
      if (snapshot.ok) store.receiveSnapshot(snapshot.value);
      if (workspaces.ok) useWorkspaces.getState().hydrate(workspaces.value);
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
      bridge.autoMorph.onChanged((prefs) => useShell.getState().setAutoMorph(prefs)),
      bridge.theme.onChanged((theme) => {
        useShell.getState().setTheme(theme);
        applyResolvedTheme(theme.resolved);
      }),
      bridge.api.onStateChanged((api) => useShell.getState().setConnection({ api })),
      bridge.workspace.onProgress((event) => useWorkspaces.getState().receive(event)),
      // Choosing a tab returns to browsing; the workspace stays available in the sidebar.
      useShell.subscribe((state, previous) => {
        const next = activeTab(state.snapshot)?.id;
        if (next !== activeTab(previous.snapshot)?.id && previous.snapshot)
          useWorkspaces.getState().show(null);
      }),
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
          case "toggle-graph-inspector":
            s.toggleInspector();
            break;
          case "toggle-morph": {
            // Switching views never reloads the page; main validates the document identity.
            const tab = activeTab(s.snapshot);
            const mode = tab?.viewMode === "morph" ? "original" : "morph";
            if (tab && (mode === "original" || tab.lifecycle === "ready"))
              void bridge.generation.command({
                type: "view",
                mode,
                tabId: tab.id,
                pageInstanceId: tab.pageInstanceId,
                navigationEpoch: tab.navigationEpoch,
              });
            break;
          }
          case "space-appearance":
            if (s.snapshot)
              s.openOverlay({ kind: "appearance", spaceId: s.snapshot.activeSpaceId });
            break;
          case "new-workspace":
            s.closeOverlay();
            useWorkspaces.getState().show({ kind: "compose" });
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
  // Opening over a live page first paints a still frame of it beneath the overlay, then detaches
  // the view, so the page stays visible (dimmed) instead of flashing away.
  // The workspace view also replaces the canvas, without a still frame of the page beneath it.
  useEffect(() => {
    let sequence = 0;
    let previous: { kind: string | null; workspace: boolean } = { kind: null, workspace: false };
    const sync = () => {
      const overlay = useShell.getState().overlay?.kind ?? null;
      // The appearance popover is a transient menu-class surface over the canvas.
      const kind: ShellOverlay | null = overlay === "appearance" ? "menu" : overlay;
      const workspace = useWorkspaces.getState().view !== null;
      const before = previous;
      previous = { kind, workspace };
      const bridge = getBridge();
      if ((kind === before.kind && workspace === before.workspace) || !bridge) return;
      const run = ++sequence;
      const overlays: ShellOverlay[] = [
        ...(kind ? [kind] : []),
        ...(workspace ? (["workspace"] as const) : []),
      ];
      if (workspace) {
        void bridge.view.setOverlays(overlays);
      } else if (kind && !before.kind && !before.workspace) {
        void (async () => {
          const frame = await bridge.view.captureBackdrop();
          if (run !== sequence) return;
          useShell.getState().setBackdrop(frame.ok ? frame.value : null);
          await nextPaint();
          if (run === sequence) await bridge.view.setOverlays(overlays);
        })();
      } else if (kind) {
        void bridge.view.setOverlays(overlays);
      } else {
        void bridge.view.setOverlays([]).then(() => {
          if (run === sequence) useShell.getState().setBackdrop(null);
        });
      }
    };
    const offs = [useShell.subscribe(sync), useWorkspaces.subscribe(sync)];
    return () => {
      for (const off of offs) off();
    };
  }, []);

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

/** Resolves after the next frame is painted, or shortly if frames are throttled. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 60);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });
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
