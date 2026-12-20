import type { FavoriteId, SpaceId, TabId, UiCommandEvent } from "@morph/contracts";
import { app, type BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";
import type { BrowserController } from "./controller.js";

export interface MenuDeps {
  controller: BrowserController;
  sendUi: (event: UiCommandEvent) => void;
  window: () => BrowserWindow | null;
}

const run = (task: () => unknown) => () => {
  void Promise.resolve()
    .then(task)
    .catch(() => {
      // Commands from menus act on current state; a vanished tab is not an error to surface.
    });
};

/**
 * Application menu. Browser-reserved shortcuts (⌘T, ⌘W, ⌘L, ⌘R, ⌘[, ⌘] ...) are registered as
 * menu accelerators, which take precedence over web pages as in other macOS browsers.
 * ⌘K is page-first: it is shown here but not registered, so web apps that use ⌘K keep it; the
 * trusted shell handles ⌘K itself when it has focus.
 */
export function installApplicationMenu(deps: MenuDeps): void {
  const { controller: c, sendUi } = deps;
  const active = () => c.activeTabId;
  const onActive = (fn: (tabId: TabId) => unknown) =>
    run(() => {
      const tabId = active();
      if (tabId) return fn(tabId);
    });
  const exec = (command: Parameters<BrowserController["execute"]>[0]) =>
    run(() => c.execute(command));

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        {
          id: "settings",
          label: "Settings…",
          accelerator: "CmdOrCtrl+,",
          click: () => sendUi({ command: "open-settings" }),
        },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "File",
      submenu: [
        {
          id: "new-tab",
          label: "New Tab",
          accelerator: "CmdOrCtrl+T",
          click: () => sendUi({ command: "open-palette-new-tab" }),
        },
        {
          id: "new-blank-tab",
          label: "New Blank Tab",
          accelerator: "CmdOrCtrl+Shift+N",
          click: exec({ type: "tab.create", activate: true }),
        },
        {
          id: "open-location",
          label: "Open Location…",
          accelerator: "CmdOrCtrl+L",
          click: () => sendUi({ command: "focus-address" }),
        },
        { type: "separator" },
        {
          id: "close-tab",
          label: "Close Tab",
          accelerator: "CmdOrCtrl+W",
          click: run(() => {
            const tabId = active();
            if (tabId) c.closeTab(tabId);
            else deps.window()?.close();
          }),
        },
        {
          id: "reopen-closed-tab",
          label: "Reopen Closed Tab",
          accelerator: "CmdOrCtrl+Shift+T",
          click: exec({ type: "tab.reopen-closed" }),
        },
        {
          id: "duplicate-tab",
          label: "Duplicate Tab",
          click: onActive((tabId) => c.execute({ type: "tab.duplicate", tabId })),
        },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          id: "command-palette",
          label: "Command Palette",
          accelerator: "CmdOrCtrl+K",
          registerAccelerator: false,
          click: () => sendUi({ command: "open-palette" }),
        },
        {
          id: "toggle-sidebar",
          label: "Toggle Sidebar",
          accelerator: "CmdOrCtrl+Shift+L",
          click: () => sendUi({ command: "toggle-sidebar" }),
        },
        {
          id: "toggle-morph",
          label: "Switch Original / Morph",
          accelerator: "CmdOrCtrl+Shift+M",
          click: () => sendUi({ command: "toggle-morph" }),
        },
        {
          id: "new-workspace",
          label: "New Workspace from Tabs…",
          click: () => sendUi({ command: "new-workspace" }),
        },
        {
          id: "space-appearance",
          label: "Customize Space Appearance…",
          click: () => sendUi({ command: "space-appearance" }),
        },
        { type: "separator" },
        {
          id: "reload",
          label: "Reload Page",
          accelerator: "CmdOrCtrl+R",
          click: onActive((tabId) => c.execute({ type: "tab.reload", tabId })),
        },
        {
          id: "stop",
          label: "Stop Loading",
          accelerator: "CmdOrCtrl+.",
          click: onActive((tabId) => c.execute({ type: "tab.stop", tabId })),
        },
        { type: "separator" },
        {
          id: "zoom-reset",
          label: "Actual Size",
          accelerator: "CmdOrCtrl+0",
          click: run(() => c.zoomActive(null)),
        },
        {
          id: "zoom-in",
          label: "Zoom In",
          accelerator: "CmdOrCtrl+=",
          click: run(() => c.zoomActive(0.5)),
        },
        {
          id: "zoom-out",
          label: "Zoom Out",
          accelerator: "CmdOrCtrl+-",
          click: run(() => c.zoomActive(-0.5)),
        },
        { type: "separator" },
        { role: "togglefullscreen" },
        // Development builds only (AD-42): inspect the active tab's Semantic Page Graph.
        ...(app.isPackaged
          ? []
          : ([
              { type: "separator" },
              {
                id: "graph-inspector",
                label: "Page Graph Inspector",
                accelerator: "Alt+CmdOrCtrl+G",
                click: () => sendUi({ command: "toggle-graph-inspector" }),
              },
            ] satisfies MenuItemConstructorOptions[])),
      ],
    },
    {
      label: "History",
      submenu: [
        {
          id: "back",
          label: "Back",
          accelerator: "CmdOrCtrl+[",
          click: onActive((tabId) => c.execute({ type: "tab.back", tabId })),
        },
        {
          id: "forward",
          label: "Forward",
          accelerator: "CmdOrCtrl+]",
          click: onActive((tabId) => c.execute({ type: "tab.forward", tabId })),
        },
      ],
    },
    {
      label: "Tabs",
      submenu: [
        {
          id: "next-tab",
          label: "Next Tab",
          accelerator: "Ctrl+Tab",
          click: run(() => c.selectRelative(1)),
        },
        {
          id: "previous-tab",
          label: "Previous Tab",
          accelerator: "Ctrl+Shift+Tab",
          click: run(() => c.selectRelative(-1)),
        },
        {
          label: "Next Tab",
          accelerator: "CmdOrCtrl+Shift+]",
          visible: false,
          click: run(() => c.selectRelative(1)),
        },
        {
          label: "Previous Tab",
          accelerator: "CmdOrCtrl+Shift+[",
          visible: false,
          click: run(() => c.selectRelative(-1)),
        },
        { type: "separator" },
        ...Array.from(
          { length: 9 },
          (_, i): MenuItemConstructorOptions => ({
            id: `select-tab-${i + 1}`,
            label: i === 8 ? "Last Tab" : `Tab ${i + 1}`,
            accelerator: `CmdOrCtrl+${i + 1}`,
            click: run(() => c.selectIndex(i === 8 ? -1 : i)),
          }),
        ),
        { type: "separator" },
        {
          id: "pin-tab",
          label: "Pin or Unpin Tab",
          click: onActive((tabId) =>
            c.execute({ type: "tab.set-pinned", tabId, pinned: !c.tabInfo(tabId).pinned }),
          ),
        },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Native context menu for a tab row (renders above the website view without layering work). */
export function showTabMenu(deps: MenuDeps, tabId: TabId): void {
  const { controller: c } = deps;
  const tab = c.tabInfo(tabId);
  const snapshot = c.snapshot();
  const favorite = tab.url ? snapshot.favorites.find((f) => f.url === tab.url) : undefined;
  const otherSpaces = snapshot.spaces.filter((s) => s.id !== tab.spaceId);
  const exec = (command: Parameters<BrowserController["execute"]>[0]) =>
    run(() => c.execute(command));
  const template: MenuItemConstructorOptions[] = [
    { label: "Reload", enabled: tab.url !== null, click: exec({ type: "tab.reload", tabId }) },
    {
      label: "Duplicate Tab",
      enabled: tab.url !== null,
      click: exec({ type: "tab.duplicate", tabId }),
    },
    { type: "separator" },
    {
      label: tab.pinned ? "Unpin Tab" : "Pin Tab",
      click: exec({ type: "tab.set-pinned", tabId, pinned: !tab.pinned }),
    },
    favorite
      ? {
          label: "Remove from Favorites",
          click: exec({ type: "favorite.remove", favoriteId: favorite.id }),
        }
      : {
          label: "Add to Favorites",
          enabled: tab.url !== null,
          click: exec({ type: "favorite.add", tabId }),
        },
    {
      label: "Move to Space",
      submenu: [
        ...otherSpaces.map(
          (space): MenuItemConstructorOptions => ({
            label: space.name,
            click: exec({ type: "tab.move-to-space", tabId, spaceId: space.id }),
          }),
        ),
        ...(otherSpaces.length ? [{ type: "separator" as const }] : []),
        {
          label: "New Space",
          click: run(async () => {
            const { createdId } = await c.execute({ type: "space.create" });
            if (createdId)
              await c.execute({ type: "tab.move-to-space", tabId, spaceId: createdId });
            await c.execute({ type: "tab.select", tabId });
          }),
        },
      ],
    },
    { type: "separator" },
    { label: "Close Tab", click: run(() => c.closeTab(tabId)) },
  ];
  popup(deps, template);
}

export function showSpaceMenu(deps: MenuDeps, spaceId: SpaceId): void {
  const { controller: c } = deps;
  const spaces = c.spaces();
  const index = spaces.findIndex((s) => s.id === spaceId);
  if (index < 0) return;
  popup(deps, [
    { label: "Rename…", click: () => deps.sendUi({ command: "rename-space", spaceId }) },
    {
      label: "Move Left",
      enabled: index > 0,
      click: run(() => c.execute({ type: "space.reorder", spaceId, index: index - 1 })),
    },
    {
      label: "Move Right",
      enabled: index < spaces.length - 1,
      click: run(() => c.execute({ type: "space.reorder", spaceId, index: index + 1 })),
    },
    { type: "separator" },
    {
      label: "Delete Space…",
      enabled: spaces.length > 1,
      click: run(() => c.execute({ type: "space.delete", spaceId })),
    },
  ]);
}

export function showFavoriteMenu(deps: MenuDeps, favoriteId: FavoriteId): void {
  const { controller: c } = deps;
  popup(deps, [
    { label: "Open", click: run(() => c.execute({ type: "favorite.open", favoriteId })) },
    { type: "separator" },
    {
      label: "Remove from Favorites",
      click: run(() => c.execute({ type: "favorite.remove", favoriteId })),
    },
  ]);
}

function popup(deps: MenuDeps, template: MenuItemConstructorOptions[]): void {
  const window = deps.window();
  if (!window) return;
  Menu.buildFromTemplate(template).popup({ window });
}
