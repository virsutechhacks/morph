"use client";

import { SIDEBAR_DEFAULT_WIDTH, SIDEBAR_RESIZE_MAX, SIDEBAR_RESIZE_MIN } from "@morph/contracts";
import { cn, Icon } from "@morph/design-system";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useChromeStyle } from "../../lib/appearance";
import { activeTab, updatePreferences, useShell } from "../../lib/store";
import { NARROW_WINDOW, useShellSync } from "../../lib/use-shell-sync";
import { GraphInspector } from "../dev/graph-inspector";
import { CommandPalette } from "../palette/command-palette";
import { SettingsDialog } from "../settings/settings-dialog";
import { AppearancePopover } from "./appearance-popover";
import { Canvas } from "./canvas";
import { Sidebar } from "./sidebar";
import { Toolbar } from "./toolbar";

/** S01 browser shell: sidebar, toolbar and the native website canvas. */
export function BrowserShell() {
  useShellSync();
  const connected = useShell((s) => s.connected);
  const snapshot = useShell((s) => s.snapshot);
  const preferences = useShell((s) => s.preferences);
  const peek = useShell((s) => s.sidebarPeek);
  const inspector = useShell((s) => s.inspectorOpen && s.appInfo?.packaged === false);
  const narrow = useNarrowWindow();
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const chrome = useChromeStyle(snapshot?.activeSpaceId);

  if (connected === false) return <Disconnected />;
  if (!snapshot || !preferences) return <div className="h-screen bg-window" />;

  const hidden = narrow ? !peek : preferences.sidebar.collapsed;
  // Stored widths outside the offered range (from earlier versions) display clamped.
  const width = clampWidth(dragWidth ?? preferences.sidebar.width);
  const tab = activeTab(snapshot);

  return (
    <div
      className="shell flex h-screen w-screen overflow-hidden"
      data-sidebar={hidden ? "hidden" : "visible"}
      data-gradient={chrome.gradient || undefined}
      style={chrome.vars}
    >
      <div
        className={cn(
          "relative h-full shrink-0 overflow-hidden",
          dragWidth === null &&
            "transition-[width] duration-(--morph-duration-sidebar) ease-standard",
        )}
        style={{ width: hidden ? 0 : width }}
      >
        <Sidebar snapshot={snapshot} width={width} />
        {!hidden ? (
          <ResizeHandle
            width={width}
            onDrag={setDragWidth}
            onCommit={(next) => {
              setDragWidth(null);
              if (next !== preferences.sidebar.width)
                void updatePreferences({ sidebar: { width: next } });
            }}
          />
        ) : null}
      </div>
      <div className={cn("flex min-w-0 flex-1 flex-col", hidden && "pl-(--morph-canvas-inset)")}>
        <Toolbar tab={tab} sidebarHidden={hidden} />
        <div className="flex min-h-0 flex-1">
          <Canvas tab={tab} />
          {inspector ? <GraphInspector tab={tab} /> : null}
        </div>
      </div>
      <CommandPalette />
      <SettingsDialog />
      <AppearancePopover />
      <Message />
    </div>
  );
}

function ResizeHandle({
  width,
  onDrag,
  onCommit,
}: {
  width: number;
  onDrag: (width: number) => void;
  onCommit: (width: number) => void;
}) {
  const clamp = clampWidth;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a resizer.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_RESIZE_MIN}
      aria-valuemax={SIDEBAR_RESIZE_MAX}
      aria-valuenow={width}
      tabIndex={0}
      data-testid="sidebar-resizer"
      className="sb-resizer"
      onDoubleClick={() => onCommit(SIDEBAR_DEFAULT_WIDTH)}
      onKeyDown={(event) => {
        if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          onCommit(event.key === "Home" ? SIDEBAR_RESIZE_MIN : SIDEBAR_RESIZE_MAX);
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onCommit(clamp(width + (event.key === "ArrowLeft" ? -8 : 8)));
        }
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        const startX = event.clientX;
        const target = event.currentTarget;
        target.setPointerCapture(event.pointerId);
        let next = width;
        const move = (e: PointerEvent) => {
          next = clamp(width + e.clientX - startX);
          onDrag(next);
        };
        const up = () => {
          target.removeEventListener("pointermove", move);
          target.removeEventListener("pointerup", up);
          target.removeEventListener("pointercancel", up);
          onCommit(next);
        };
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
        target.addEventListener("pointercancel", up);
      }}
    />
  );
}

function clampWidth(value: number) {
  return Math.round(Math.min(SIDEBAR_RESIZE_MAX, Math.max(SIDEBAR_RESIZE_MIN, value)));
}

function useNarrowWindow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const update = () => setNarrow(window.innerWidth < NARROW_WINDOW);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return narrow;
}

function Message() {
  const message = useShell((s) => s.message);
  const clear = useShell((s) => s.showMessage);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => clear(null), 5000);
    return () => clearTimeout(timer);
  }, [message, clear]);
  if (!message) return null;
  // Shown inside the toolbar row's area so it never needs to cover the native website view.
  return (
    <div
      role="alert"
      data-testid="shell-message"
      className="overlay-surface popover-in fixed top-1.5 left-1/2 z-50 flex max-w-[min(520px,60vw)] -translate-x-1/2 items-center gap-2 py-1 pr-1 pl-3 text-meta"
    >
      <span className="truncate">{message}</span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => clear(null)}
        className="chrome-button size-6 min-w-6 p-0"
      >
        <Icon icon={X} size={16} />
      </button>
    </div>
  );
}

function Disconnected() {
  return (
    <main
      className="flex h-screen items-center justify-center bg-window p-12"
      data-testid="disconnected"
    >
      <div className="max-w-md">
        <h1 className="text-heading-md text-text-primary">MORPH</h1>
        <p className="mt-2 text-ui-lg text-text-secondary-chrome" data-testid="bridge-state">
          The desktop bridge is unavailable. Browser controls only work inside the MORPH desktop
          app.
        </p>
      </div>
    </main>
  );
}
