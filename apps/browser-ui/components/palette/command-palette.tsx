"use client";

import { describeRejection, resolveNavigationInput, searchEngineLabels } from "@morph/browser-core";
import {
  type BrowserCommand,
  type BrowserSnapshot,
  defaultBrowserPreferences,
  type ThemePreference,
} from "@morph/contracts";
import { cn, Dialog, Icon, Kbd } from "@morph/design-system";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Clock,
  Copy,
  Globe,
  Layers,
  type LucideIcon,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Undo2,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  activeTab,
  type PaletteMode,
  runCommand,
  setThemePreference,
  useShell,
} from "../../lib/store";
import { hostOf, tabLabel } from "../../lib/url";
import { toggleSidebar } from "../../lib/use-shell-sync";
import { useWorkspaces } from "../../lib/workspaces";
import { Favicon } from "../shell/favicon";
import { switchView } from "../shell/morph-view";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: ReactNode;
  icon?: LucideIcon;
  favicon?: string | null;
  /** Absent means the item is shown as unavailable and cannot run. */
  run?: () => unknown;
  keywords?: string;
}

const matches = (query: string, ...fields: (string | undefined | null)[]) =>
  fields.some((f) => f?.toLowerCase().includes(query));

export function CommandPalette() {
  const overlay = useShell((s) => s.overlay);
  const open = overlay?.kind === "palette";
  const mode: PaletteMode = overlay?.kind === "palette" ? overlay.mode : "current";
  const close = useShell((s) => s.closeOverlay);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={mode === "new-tab" ? "Open in a new tab" : "Command palette"}
      hideTitle
      className="overlay-surface top-[14vh] w-[min(640px,calc(100vw-48px))] overflow-hidden"
    >
      {open ? <PaletteBody mode={mode} onDone={close} /> : null}
    </Dialog>
  );
}

function PaletteBody({ mode, onDone }: { mode: PaletteMode; onDone: () => void }) {
  const snapshot = useShell((s) => s.snapshot) as BrowserSnapshot;
  const engine = useShell(
    (s) => s.preferences?.search.engine ?? defaultBrowserPreferences.search.engine,
  );
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const items = useMemo(
    () => buildItems(snapshot, mode, query, engine),
    [snapshot, mode, query, engine],
  );
  const runnable = items.filter((i) => i.run);

  const selectedId = runnable[selected]?.id;
  useEffect(() => {
    if (selectedId)
      document.getElementById(`palette-${selectedId}`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const execute = (item: PaletteItem | undefined) => {
    if (!item?.run) return;
    onDone();
    void item.run();
  };

  let lastGroup = "";
  return (
    <div className="flex flex-col">
      <label className="flex h-14 items-center gap-3 border-border border-b px-5">
        <Icon icon={Search} size={18} className="shrink-0 text-text-secondary-chrome" />
        <input
          // biome-ignore lint/a11y/noAutofocus: a command palette exists to be typed into.
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={
            runnable[selected] ? `palette-${runnable[selected].id}` : undefined
          }
          aria-label={
            mode === "new-tab" ? "Open in a new tab" : "Search tabs, commands and the web"
          }
          data-testid="palette-input"
          value={query}
          spellCheck={false}
          autoComplete="off"
          placeholder={
            mode === "new-tab"
              ? "Search or enter address for a new tab"
              : "Search tabs, commands and the web"
          }
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setSelected(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setSelected((s) => Math.min(runnable.length - 1, s + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setSelected((s) => Math.max(0, s - 1));
            } else if (event.key === "Enter") {
              event.preventDefault();
              execute(runnable[selected]);
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-ui-lg text-text-primary outline-none placeholder:text-text-secondary-chrome"
        />
        <Kbd>esc</Kbd>
      </label>
      <div
        ref={listRef}
        id="palette-results"
        role="listbox"
        aria-label="Results"
        data-testid="palette-results"
        className="max-h-[min(420px,55vh)] overflow-y-auto p-2"
      >
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-ui text-text-secondary-chrome">
            No matching tabs or commands
          </p>
        ) : null}
        {items.map((item) => {
          const header = item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          const index = runnable.indexOf(item);
          const isSelected = index === selected && index >= 0;
          return (
            <div key={item.id}>
              {header ? (
                <div className="px-3 pt-3 pb-1.5 text-meta-strong text-text-secondary-chrome">
                  {header}
                </div>
              ) : null}
              <div
                id={`palette-${item.id}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={!item.run}
                tabIndex={-1}
                data-testid="palette-item"
                onMouseMove={() => index >= 0 && index !== selected && setSelected(index)}
                onClick={() => execute(item)}
                onKeyDown={() => {}}
                className={cn(
                  "flex h-9 cursor-default items-center gap-3 rounded-control px-3 text-ui",
                  item.run ? "text-text-primary" : "text-disabled-foreground",
                  isSelected && "bg-selected font-medium",
                )}
              >
                {item.favicon !== undefined ? (
                  <Favicon src={item.favicon} />
                ) : item.icon ? (
                  <Icon
                    icon={item.icon}
                    size={16}
                    className="shrink-0 text-text-secondary-chrome"
                  />
                ) : null}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {isSelected && <Kbd aria-hidden>↵</Kbd>}
                {item.hint ? (
                  <span className="max-w-[45%] shrink-0 truncate text-meta text-text-secondary-chrome">
                    {item.hint}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function buildItems(
  snapshot: BrowserSnapshot,
  mode: PaletteMode,
  rawQuery: string,
  engine: keyof typeof searchEngineLabels,
) {
  const query = rawQuery.trim().toLowerCase();
  const items: PaletteItem[] = [];
  const current = activeTab(snapshot);
  const shell = useShell.getState();
  const spaceName = new Map(snapshot.spaces.map((s) => [s.id, s.name]));
  const exec = (command: BrowserCommand) => () => runCommand(command);
  const inNewTab = mode === "new-tab" || !current;

  // 1. Navigate: the typed text resolved exactly as main will resolve it.
  if (query) {
    const target = resolveNavigationInput(rawQuery, engine);
    const navigate = (input: string) =>
      inNewTab || !current
        ? runCommand({ type: "tab.create", input })
        : runCommand({ type: "tab.navigate", tabId: current.id, input });
    if (target.kind === "rejected") {
      items.push({ id: "nav", group: "Open", label: describeRejection(target), icon: Ban });
    } else {
      items.push({
        id: "nav",
        group: "Open",
        label:
          target.kind === "url"
            ? target.url
            : `Search ${searchEngineLabels[engine]} for “${rawQuery.trim()}”`,
        hint: inNewTab ? "New tab" : "This tab",
        icon: target.kind === "url" ? Globe : Search,
        run: () => navigate(rawQuery),
      });
    }
  }

  // 2. Open tabs (all spaces).
  const tabs = snapshot.spaces.flatMap((space) =>
    [...space.pinnedTabIds, ...space.tabIds]
      .map((id) => snapshot.tabs.find((t) => t.id === id))
      .filter((t) => t !== undefined),
  );
  const matchingTabs = tabs.filter((t) =>
    query ? matches(query, t.title, t.url) : t.spaceId === snapshot.activeSpaceId,
  );
  for (const tab of matchingTabs.slice(0, query ? 8 : 5)) {
    if (!query && tab.id === current?.id) continue;
    items.push({
      id: `tab-${tab.id}`,
      group: "Switch to Tab",
      label: tabLabel(tab),
      hint: tab.spaceId === snapshot.activeSpaceId ? hostOf(tab.url) : spaceName.get(tab.spaceId),
      favicon: tab.favicon,
      run: exec({ type: "tab.select", tabId: tab.id }),
    });
  }

  // 3. Recent sites not already open.
  if (query) {
    const open = new Set(tabs.map((t) => t.url));
    for (const site of snapshot.recentSites
      .filter((r) => !open.has(r.url) && matches(query, r.title, r.url))
      .slice(0, 4)) {
      items.push({
        id: `recent-${site.url}`,
        group: "Recent",
        label: site.title || hostOf(site.url),
        hint: hostOf(site.url),
        favicon: site.favicon,
        run: () =>
          inNewTab || !current
            ? runCommand({ type: "tab.create", input: site.url })
            : runCommand({ type: "tab.navigate", tabId: current.id, input: site.url }),
      });
    }
  }

  // 4. Spaces.
  for (const space of snapshot.spaces) {
    if (space.id === snapshot.activeSpaceId && !query) continue;
    if (query && !matches(query, space.name, "space")) continue;
    items.push({
      id: `space-${space.id}`,
      group: "Spaces",
      label: `Switch to ${space.name}`,
      icon: Layers,
      hint: space.id === snapshot.activeSpaceId ? "Current" : undefined,
      run: exec({ type: "space.select", spaceId: space.id }),
    });
  }

  // 5. Commands: only implemented actions are runnable.
  const theme = (preference: ThemePreference) => () => setThemePreference(preference);
  const commands: (PaletteItem & { when?: boolean })[] = [
    {
      id: "new-tab",
      group: "Commands",
      label: "New Tab",
      icon: Plus,
      hint: <Kbd>⌘T</Kbd>,
      run: exec({ type: "tab.create" }),
    },
    {
      id: "close-tab",
      group: "Commands",
      label: "Close Tab",
      icon: X,
      hint: <Kbd>⌘W</Kbd>,
      when: current !== null,
      ...(current ? { run: exec({ type: "tab.close", tabId: current.id }) } : {}),
    },
    {
      id: "reopen",
      group: "Commands",
      label: "Reopen Closed Tab",
      icon: RotateCcw,
      hint: <Kbd>⇧⌘T</Kbd>,
      ...(snapshot.closedTabCount > 0 ? { run: exec({ type: "tab.reopen-closed" }) } : {}),
    },
    {
      id: "reload",
      group: "Commands",
      label: "Reload Page",
      icon: RotateCw,
      hint: <Kbd>⌘R</Kbd>,
      when: current?.url != null,
      ...(current ? { run: exec({ type: "tab.reload", tabId: current.id }) } : {}),
    },
    {
      id: "back",
      group: "Commands",
      label: "Back",
      icon: ArrowLeft,
      hint: <Kbd>⌘[</Kbd>,
      when: current?.canGoBack === true,
      ...(current ? { run: exec({ type: "tab.back", tabId: current.id }) } : {}),
    },
    {
      id: "forward",
      group: "Commands",
      label: "Forward",
      icon: ArrowRight,
      hint: <Kbd>⌘]</Kbd>,
      when: current?.canGoForward === true,
      ...(current ? { run: exec({ type: "tab.forward", tabId: current.id }) } : {}),
    },
    {
      id: "duplicate",
      group: "Commands",
      label: "Duplicate Tab",
      icon: Copy,
      when: current?.url != null,
      ...(current ? { run: exec({ type: "tab.duplicate", tabId: current.id }) } : {}),
    },
    {
      id: "pin",
      group: "Commands",
      label: current?.pinned ? "Unpin Tab" : "Pin Tab",
      icon: Pin,
      when: current !== null,
      ...(current
        ? { run: exec({ type: "tab.set-pinned", tabId: current.id, pinned: !current.pinned }) }
        : {}),
    },
    {
      id: "favorite",
      group: "Commands",
      label: "Add to Favorites",
      icon: Star,
      when: current?.url != null && !snapshot.favorites.some((f) => f.url === current.url),
      ...(current ? { run: exec({ type: "favorite.add", tabId: current.id }) } : {}),
    },
    {
      id: "new-space",
      group: "Commands",
      label: "New Space",
      icon: Plus,
      run: exec({ type: "space.create" }),
    },
    {
      id: "rename-space",
      group: "Commands",
      label: "Rename Space",
      icon: Pencil,
      run: () => shell.setRenamingSpace(snapshot.activeSpaceId),
    },
    {
      id: "sidebar",
      group: "Commands",
      label: "Toggle Sidebar",
      icon: PanelLeft,
      hint: <Kbd>⇧⌘L</Kbd>,
      run: toggleSidebar,
    },
    {
      id: "settings",
      group: "Commands",
      label: "Settings",
      icon: Settings,
      hint: <Kbd>⌘,</Kbd>,
      run: () => shell.openOverlay({ kind: "settings", section: "general" }),
    },
    {
      id: "space-appearance",
      group: "Commands",
      label: "Customize Space Appearance…",
      icon: Palette,
      keywords: "theme colour color palette tint",
      run: () => shell.openOverlay({ kind: "appearance", spaceId: snapshot.activeSpaceId }),
    },
    {
      id: "theme-light",
      group: "Commands",
      label: "Appearance: Light",
      icon: Sun,
      run: theme("light"),
    },
    {
      id: "theme-dark",
      group: "Commands",
      label: "Appearance: Dark",
      icon: Moon,
      run: theme("dark"),
    },
    {
      id: "theme-system",
      group: "Commands",
      label: "Appearance: System",
      icon: Monitor,
      run: theme("system"),
    },
    {
      id: "clear-recent",
      group: "Commands",
      label: "Clear Recent Sites",
      icon: Clock,
      when: snapshot.recentSites.length > 0,
      run: exec({ type: "recent.clear" }),
    },
  ];
  for (const command of commands) {
    if (command.when === false) continue;
    if (query ? !matches(query, command.label, command.keywords) : mode === "new-tab") continue;
    const { when: _when, ...item } = command;
    items.push(item);
  }

  // 6. Morph: switching never reloads the page or starts a generation by itself.
  if (!query || matches(query, "morph", "original", "refine", "workspace", "ai")) {
    const morphing = current?.viewMode === "morph";
    items.push(
      morphing && current
        ? {
            id: "original",
            group: "Morph",
            label: "Show Original",
            icon: Undo2,
            run: () => switchView(current, "original"),
          }
        : {
            id: "morph",
            group: "Morph",
            label: "Morph This Page",
            icon: Sparkles,
            ...(current?.lifecycle === "ready"
              ? { run: () => current && switchView(current, "morph") }
              : { hint: "Open a page first" }),
          },
      ...(morphing
        ? [
            {
              id: "refine",
              group: "Morph",
              label: "Refine This Experience",
              icon: Pencil,
              run: () => shell.requestRefine(),
            },
          ]
        : []),
      {
        id: "workspace",
        group: "Morph",
        label: "Create Workspace from Tabs",
        icon: Layers,
        run: () => useWorkspaces.getState().show({ kind: "compose" }),
      },
    );
  }
  return items;
}
