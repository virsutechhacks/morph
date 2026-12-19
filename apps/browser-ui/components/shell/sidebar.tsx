"use client";

import type { BrowserSnapshot, SpaceSnapshot, TabSnapshot } from "@morph/contracts";
import { cn, Icon, IconButton, Kbd, Tooltip } from "@morph/design-system";
import { Layers, PanelLeftClose, Plus, Settings } from "lucide-react";
import { type DragEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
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
      className="relative flex h-full shrink-0 flex-col overflow-hidden bg-sidebar"
      onDragStart={() => setDragging(true)}
      onDragEnd={() => setDragging(false)}
      onDrop={() => setDragging(false)}
    >
      <div className="morph-drag flex h-11 shrink-0 items-center justify-end px-2">
        <IconButton
          icon={PanelLeftClose}
          label="Hide sidebar (⇧⌘L)"
          className="morph-no-drag text-text-secondary-chrome"
          onClick={toggleSidebar}
        />
      </div>
      <SpaceHeader space={space} />
      <Favorites snapshot={snapshot} dragging={dragging} />
      <TabList space={space} tabs={tabs} dragging={dragging} />
      <Workspaces />
      <div className="px-2 pb-1">
        <button
          type="button"
          data-testid="new-tab-button"
          onClick={() => void runCommand({ type: "tab.create" })}
          className="morph-focusable group flex h-9 w-full items-center gap-2 rounded-control px-2.5 text-ui text-text-secondary-chrome transition-colors duration-(--morph-duration-press) ease-standard hover:bg-hover hover:text-text-primary"
        >
          <Icon icon={Plus} size={16} />
          <span className="flex-1 text-left">New Tab</span>
          <Kbd className="opacity-75 group-hover:opacity-100">⌘T</Kbd>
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
    <section
      aria-label="Workspaces"
      className="mx-2 max-h-[32%] shrink-0 overflow-y-auto border-border border-t py-2"
      data-testid="workspace-list"
    >
      <h2 className="flex h-7 items-center px-2.5 text-meta-strong text-text-secondary-chrome">
        Workspaces
      </h2>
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
            className={cn(
              "morph-focusable flex h-9 w-full items-center gap-2 rounded-control px-2.5 text-left text-ui text-text-primary transition-colors duration-(--morph-duration-press) ease-standard hover:bg-hover",
              current && "bg-canvas font-medium shadow-sm",
            )}
          >
            <Icon icon={Layers} size={16} className="shrink-0 text-text-secondary-chrome" />
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            <span className="shrink-0 text-meta text-text-secondary-chrome">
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
    <div className="flex h-8 shrink-0 items-center px-2">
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
          className="morph-focusable h-7 w-full rounded-control border border-border bg-canvas px-2 text-ui-strong text-text-primary outline-none"
        />
      ) : (
        <h2
          className="truncate px-2.5 text-ui-lg font-semibold tracking-[-0.015em] text-text-primary"
          title="Double-click to rename this space"
          onDoubleClick={() => setRenaming(space.id)}
          data-testid="space-name"
        >
          {space.name}
        </h2>
      )}
    </div>
  );
}

function Favorites({ snapshot, dragging }: { snapshot: BrowserSnapshot; dragging: boolean }) {
  const [over, setOver] = useState(false);
  if (snapshot.favorites.length === 0 && !dragging) return null;
  return (
    <section
      aria-label="Favorites"
      className={cn(
        "mx-2 mt-1 mb-3 grid grid-cols-4 gap-2 rounded-menu",
        snapshot.favorites.length === 0 && "min-h-11 border border-dashed border-border",
        over && "bg-hover",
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
        <p className="col-span-4 self-center text-center text-meta text-text-secondary-chrome">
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
              className="morph-focusable flex h-11 items-center justify-center rounded-menu bg-canvas shadow-xs transition-colors duration-(--morph-duration-press) ease-standard hover:bg-selected"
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
      className="min-h-0 flex-1 overflow-y-auto px-2 pb-1"
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null);
      }}
    >
      {space.pinnedTabIds.length > 0 ? (
        <div className="flex flex-col gap-1" data-testid="pinned-tabs">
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
          className={cn(
            "flex h-9 items-center justify-center rounded-control border border-dashed border-border text-meta text-text-secondary-chrome",
            pinZone && "bg-hover",
          )}
        >
          Drop here to pin
        </div>
      ) : null}
      {space.pinnedTabIds.length > 0 || dragging ? (
        <hr className="mx-2.5 my-2 h-px border-0 bg-border" />
      ) : null}
      <div className="flex flex-col gap-1" data-testid="ordinary-tabs">
        {space.tabIds.map(row)}
      </div>
    </div>
  );
}

function SpacesFooter({ snapshot }: { snapshot: BrowserSnapshot }) {
  const openOverlay = useShell((s) => s.openOverlay);
  const [over, setOver] = useState<string | null>(null);
  return (
    <footer className="flex h-11 shrink-0 items-center gap-1 border-border border-t px-2">
      <IconButton
        icon={Settings}
        label="Settings (⌘,)"
        className="text-text-secondary-chrome"
        onClick={() => openOverlay({ kind: "settings", section: "general" })}
      />
      <nav
        aria-label="Spaces"
        className="flex min-w-0 flex-1 items-center justify-center gap-1 overflow-x-auto"
      >
        {snapshot.spaces.map((space) => {
          const active = space.id === snapshot.activeSpaceId;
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
                className={cn(
                  "morph-focusable flex size-7 shrink-0 items-center justify-center rounded-control text-meta-strong uppercase transition-colors duration-(--morph-duration-press) ease-standard",
                  active
                    ? "bg-accent text-accent-foreground"
                    : "text-text-secondary-chrome hover:bg-hover hover:text-text-primary",
                  over === space.id && "ring-2 ring-focus-ring",
                )}
              >
                {[...space.name][0] ?? "?"}
              </button>
            </Tooltip>
          );
        })}
      </nav>
      <IconButton
        icon={Plus}
        label="New space"
        data-testid="new-space-button"
        className="text-text-secondary-chrome"
        onClick={() => void runCommand({ type: "space.create" })}
      />
    </footer>
  );
}
