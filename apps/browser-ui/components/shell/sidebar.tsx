"use client";

import type { BrowserSnapshot, SpaceSnapshot, TabSnapshot } from "@morph/contracts";
import { cn, Icon, spaceChrome, Tooltip } from "@morph/design-system";
import { Layers, Palette, PanelLeftClose, Plus, Settings } from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { appearanceOf } from "../../lib/appearance";
import { getBridge } from "../../lib/bridge";
import { runCommand, tabsById, useShell } from "../../lib/store";
import { toggleSidebar } from "../../lib/use-shell-sync";
import { useWorkspaces } from "../../lib/workspaces";
import { Favicon } from "./favicon";
import { TAB_DRAG_TYPE, TabRow } from "./tab-row";

type Drop = { tabId: string; position: "before" | "after" } | null;

const isTabDrag = (event: DragEvent) => event.dataTransfer.types.includes(TAB_DRAG_TYPE);

export function Sidebar({ snapshot, width }: { snapshot: BrowserSnapshot; width: number }) {
  const space = snapshot.spaces.find((s) => s.id === snapshot.activeSpaceId) as SpaceSnapshot;
  const tabs = useMemo(() => tabsById(snapshot), [snapshot]);
  const [dragging, setDragging] = useState(false);

  return (
    <aside
      aria-label="Sidebar"
      data-testid="sidebar"
      style={{ width }}
      className="sb relative shrink-0 overflow-hidden"
      onDragStart={() => setDragging(true)}
      onDragEnd={() => setDragging(false)}
      onDrop={() => setDragging(false)}
    >
      {/* Clearance for the native macOS window controls, which macOS draws at 16, 16. */}
      <div className="morph-drag flex h-11 shrink-0 items-center justify-end px-2">
        <button
          type="button"
          aria-label="Hide sidebar (⇧⌘L)"
          title="Hide sidebar (⇧⌘L)"
          className="chrome-button morph-no-drag"
          onClick={toggleSidebar}
        >
          <Icon icon={PanelLeftClose} size={18} />
        </button>
      </div>
      <div key={space.id} className="sb-space-swap flex min-h-0 flex-1 flex-col">
        <SpaceHeader space={space} />
        <Favorites snapshot={snapshot} dragging={dragging} />
        <TabList space={space} tabs={tabs} dragging={dragging} />
      </div>
      <Workspaces />
      <div className="px-2.5 pb-1">
        <button
          type="button"
          data-testid="new-tab-button"
          onClick={() => void runCommand({ type: "tab.create" })}
          className="sb-new"
        >
          <Icon icon={Plus} size={16} />
          <span>New Tab</span>
          <kbd>⌘T</kbd>
        </button>
      </div>
      <SpacesFooter snapshot={snapshot} />
    </aside>
  );
}

const workspaceState: Record<string, string> = {
  capturing: "Reading sources",
  analyzing: "Comparing",
  generating: "Composing",
  streaming: "Building",
  completed: "Ready",
  cancelled: "Stopped",
  failed: "Failed",
  stale: "Sources changed",
};
/** Session workspaces. They are not tabs or spaces and are not restored after quitting. */
function Workspaces() {
  const items = useWorkspaces((s) => s.items);
  const order = useWorkspaces((s) => s.order);
  const view = useWorkspaces((s) => s.view);
  const show = useWorkspaces((s) => s.show);
  if (!order.length) return null;
  return (
    <section aria-label="Workspaces" className="sb-workspaces" data-testid="workspace-list">
      <h2>Workspaces</h2>
      {order.map((id) => {
        const item = items[id];
        if (!item) return null;
        const current = view?.kind === "workspace" && view.workspaceId === id;
        return (
          <button
            key={id}
            type="button"
            aria-current={current ? "page" : undefined}
            onClick={() => show({ kind: "workspace", workspaceId: id })}
            className="sb-row w-full border-0 bg-transparent text-left"
          >
            <Icon icon={Layers} size={16} className="shrink-0 opacity-70" />
            <span className="sb-title">{item.title}</span>
            <span className="shrink-0 pr-1.5 text-[11px] text-(--shell-label-secondary)">
              {workspaceState[item.state]}
            </span>
          </button>
        );
      })}
    </section>
  );
}

function SpaceHeader({ space }: { space: SpaceSnapshot }) {
  const renaming = useShell((s) => s.renamingSpaceId === space.id);
  const setRenaming = useShell((s) => s.setRenamingSpace);
  const editing = useShell((s) => s.overlay?.kind === "appearance");
  const openOverlay = useShell((s) => s.openOverlay);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);
  const commit = (value: string) => {
    setRenaming(null);
    const name = value.trim();
    if (name && name !== space.name)
      void runCommand({ type: "space.rename", spaceId: space.id, name });
  };
  return (
    <div className="sb-space shrink-0">
      {renaming ? (
        <input
          ref={inputRef}
          aria-label="Space name"
          defaultValue={space.name}
          maxLength={40}
          onBlur={(event) => commit(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(event.currentTarget.value);
            if (event.key === "Escape") setRenaming(null);
          }}
          className="h-7 w-full rounded-control border-0 bg-(--shell-selected) px-2 text-[14px] font-semibold text-(--shell-label)"
        />
      ) : (
        <>
          <span className="sb-space-dot" aria-hidden />
          <h2
            title="Double-click to rename this space"
            onDoubleClick={() => setRenaming(space.id)}
            data-testid="space-name"
          >
            {space.name}
          </h2>
          <button
            type="button"
            className="chrome-button"
            data-testid="appearance-button"
            aria-label={`Appearance of ${space.name}`}
            title="Space appearance"
            aria-haspopup="dialog"
            aria-expanded={editing}
            onClick={() => openOverlay({ kind: "appearance", spaceId: space.id })}
          >
            <Icon icon={Palette} size={16} />
          </button>
        </>
      )}
    </div>
  );
}

function Favorites({ snapshot, dragging }: { snapshot: BrowserSnapshot; dragging: boolean }) {
  const [over, setOver] = useState(false);
  const current = activeTabUrl(snapshot);
  if (snapshot.favorites.length === 0 && !dragging) return null;
  return (
    <section
      aria-label="Favorites"
      className={cn(
        "sb-favorites",
        snapshot.favorites.length === 0 &&
          "mx-2.5 min-h-10 rounded-[10px] border border-dashed border-(--shell-separator) px-0",
        over && "bg-(--shell-hover)",
      )}
      onDragOver={(event) => {
        if (!isTabDrag(event)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const tabId = event.dataTransfer.getData(TAB_DRAG_TYPE);
        if (tabId) void runCommand({ type: "favorite.add", tabId });
      }}
    >
      {snapshot.favorites.length === 0 ? (
        <p className="col-span-full self-center text-center text-[12px] text-(--shell-label-secondary)">
          Drop a tab to add a favorite
        </p>
      ) : (
        snapshot.favorites.map((favorite) => (
          <Tooltip key={favorite.id} content={favorite.title || favorite.url}>
            <button
              type="button"
              aria-label={favorite.title || favorite.url}
              data-testid="favorite"
              onClick={() => void runCommand({ type: "favorite.open", favoriteId: favorite.id })}
              onContextMenu={(event) => {
                event.preventDefault();
                void getBridge()?.menu.showFavorite({ favoriteId: favorite.id });
              }}
              data-active={sameSite(current, favorite.url) || undefined}
              className="sb-favorite"
            >
              <Favicon src={favorite.favicon} size={20} />
            </button>
          </Tooltip>
        ))
      )}
    </section>
  );
}

function TabList({
  space,
  tabs,
  dragging,
}: {
  space: SpaceSnapshot;
  tabs: Map<string, TabSnapshot>;
  dragging: boolean;
}) {
  const [drop, setDrop] = useState<Drop>(null);
  const [pinZone, setPinZone] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const order = [...space.pinnedTabIds, ...space.tabIds];
  useReorderMotion(listRef, order.join(","));
  const focusTarget = space.activeTabId ?? order[0] ?? null;

  const focusRow = (tabId: string | undefined) => {
    if (!tabId) return;
    listRef.current?.querySelector<HTMLElement>(`[data-tab-id="${tabId}"]`)?.focus();
  };

  const dragOver = (tab: TabSnapshot) => (event: DragEvent<HTMLDivElement>) => {
    if (!isTabDrag(event)) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    if (drop?.tabId !== tab.id || drop.position !== position) setDrop({ tabId: tab.id, position });
  };

  const dropOn = (tab: TabSnapshot) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const dragged = event.dataTransfer.getData(TAB_DRAG_TYPE);
    const position = drop?.position ?? "after";
    setDrop(null);
    if (!dragged || dragged === tab.id) return;
    const section = (tab.pinned ? space.pinnedTabIds : space.tabIds).filter((id) => id !== dragged);
    const index = section.indexOf(tab.id) + (position === "after" ? 1 : 0);
    void runCommand({ type: "tab.reorder", tabId: dragged, pinned: tab.pinned, index });
  };

  const onKeyDown = (tab: TabSnapshot) => (event: KeyboardEvent<HTMLDivElement>) => {
    const position = order.indexOf(tab.id);
    const section = tab.pinned ? space.pinnedTabIds : space.tabIds;
    const sectionIndex = section.indexOf(tab.id);
    if (event.altKey && event.shiftKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const delta = event.key === "ArrowUp" ? -1 : 1;
      const index = Math.max(0, Math.min(section.length - 1, sectionIndex + delta));
      if (index !== sectionIndex)
        void runCommand({ type: "tab.reorder", tabId: tab.id, pinned: tab.pinned, index });
      return;
    }
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusRow(order[Math.min(order.length - 1, position + 1)]);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusRow(order[Math.max(0, position - 1)]);
        break;
      case "Home":
        event.preventDefault();
        focusRow(order[0]);
        break;
      case "End":
        event.preventDefault();
        focusRow(order.at(-1));
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        void runCommand({ type: "tab.select", tabId: tab.id });
        break;
      case "ContextMenu":
        event.preventDefault();
        void getBridge()?.menu.showTab({ tabId: tab.id });
        break;
      case "F10":
        if (event.shiftKey) {
          event.preventDefault();
          void getBridge()?.menu.showTab({ tabId: tab.id });
        }
        break;
    }
  };

  const row = (tabId: string) => {
    const tab = tabs.get(tabId);
    if (!tab) return null;
    return (
      <TabRow
        key={tab.id}
        tab={tab}
        active={tab.id === space.activeTabId}
        focusable={tab.id === focusTarget}
        dropIndicator={drop?.tabId === tab.id ? drop.position : null}
        onKeyDown={onKeyDown(tab)}
        onDragOverRow={dragOver(tab)}
        onDropRow={dropOn(tab)}
      />
    );
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-orientation="vertical"
      aria-label={`Tabs in ${space.name}`}
      data-testid="tab-list"
      className="sb-tabs"
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null);
      }}
    >
      {space.pinnedTabIds.length > 0 ? (
        <div className="sb-group" data-testid="pinned-tabs">
          {space.pinnedTabIds.map(row)}
        </div>
      ) : dragging ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: drop target only; keyboard users pin via menu.
        <div
          onDragOver={(event) => {
            if (!isTabDrag(event)) return;
            event.preventDefault();
            setPinZone(true);
          }}
          onDragLeave={() => setPinZone(false)}
          onDrop={(event) => {
            setPinZone(false);
            const tabId = event.dataTransfer.getData(TAB_DRAG_TYPE);
            if (tabId) void runCommand({ type: "tab.set-pinned", tabId, pinned: true });
          }}
          className="sb-zone"
          data-over={pinZone || undefined}
        >
          Drop here to pin
        </div>
      ) : null}
      {space.pinnedTabIds.length > 0 || dragging ? <hr className="sb-divider" /> : null}
      <div className="sb-group" data-testid="ordinary-tabs">
        {space.tabIds.map(row)}
      </div>
    </div>
  );
}

function SpacesFooter({ snapshot }: { snapshot: BrowserSnapshot }) {
  const openOverlay = useShell((s) => s.openOverlay);
  const chosen = useShell((s) => s.preferences?.appearance.spaces);
  const scheme = useShell((s) => s.theme?.resolved ?? "light");
  const [over, setOver] = useState<string | null>(null);
  return (
    <footer className="sb-foot">
      <button
        type="button"
        aria-label="Settings (⌘,)"
        title="Settings (⌘,)"
        className="chrome-button"
        onClick={() => openOverlay({ kind: "settings", section: "general" })}
      >
        <Icon icon={Settings} size={16} />
      </button>
      <nav aria-label="Spaces" className="sb-spaces">
        {snapshot.spaces.map((space) => {
          const active = space.id === snapshot.activeSpaceId;
          const dot = spaceChrome(appearanceOf(snapshot, space.id, chosen), scheme).accent;
          return (
            <Tooltip key={space.id} content={space.name}>
              <button
                type="button"
                aria-label={`Space ${space.name}`}
                aria-current={active ? "true" : undefined}
                data-testid="space-button"
                onClick={() => void runCommand({ type: "space.select", spaceId: space.id })}
                onDoubleClick={() => useShell.getState().setRenamingSpace(space.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  void getBridge()?.menu.showSpace({ spaceId: space.id });
                }}
                onDragOver={(event) => {
                  if (!isTabDrag(event)) return;
                  event.preventDefault();
                  setOver(space.id);
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(event) => {
                  setOver(null);
                  const tabId = event.dataTransfer.getData(TAB_DRAG_TYPE);
                  if (tabId)
                    void runCommand({ type: "tab.move-to-space", tabId, spaceId: space.id });
                }}
                className="sb-space-button"
                data-over={over === space.id || undefined}
                style={{ ["--dot" as string]: dot }}
              >
                <span aria-hidden />
              </button>
            </Tooltip>
          );
        })}
      </nav>
      <button
        type="button"
        aria-label="New space"
        title="New space"
        data-testid="new-space-button"
        className="chrome-button"
        onClick={() => void runCommand({ type: "space.create" })}
      >
        <Icon icon={Plus} size={16} />
      </button>
    </footer>
  );
}

function activeTabUrl(snapshot: BrowserSnapshot): string | null {
  const space = snapshot.spaces.find((s) => s.id === snapshot.activeSpaceId);
  return snapshot.tabs.find((t) => t.id === space?.activeTabId)?.url ?? null;
}
function sameSite(a: string | null, b: string) {
  try {
    return !!a && new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/**
 * Reorder feedback (P14E): rows that moved glide from their previous position. Pure presentation
 * over main's authoritative order (FLIP with transforms only); skipped under reduced motion.
 */
function useReorderMotion(list: { current: HTMLElement | null }, key: string) {
  const positions = useRef(new Map<string, number>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` (the tab order) is the trigger.
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-tab-id]"));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, number>();
    for (const row of rows) {
      const id = row.dataset.tabId ?? "";
      const top = row.offsetTop;
      next.set(id, top);
      const before = positions.current.get(id);
      if (reduce || before === undefined || before === top) continue;
      row.style.transition = "none";
      row.style.transform = `translateY(${before - top}px)`;
      requestAnimationFrame(() => {
        row.style.transition = "transform var(--morph-duration-tab-select) var(--morph-ease-out)";
        row.style.transform = "";
      });
    }
    positions.current = next;
  }, [list, key]);
}
