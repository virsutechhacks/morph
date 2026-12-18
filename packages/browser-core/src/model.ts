import {
  type BrowserSnapshot,
  type Favorite,
  type FavoriteId,
  MorphError,
  type MorphErrorCode,
  type RecentSite,
  type SpaceId,
  type TabFailure,
  type TabId,
  type TabLifecycle,
  type TabNotice,
  type TabSnapshot,
} from "@morph/contracts";
import { isFragmentOnlyChange, isNavigableWebUrl } from "./navigation-input.js";

export type IdFactory = (prefix: "tab" | "space" | "fav") => string;
export const randomIds: IdFactory = (prefix) => `${prefix}_${crypto.randomUUID()}`;

export const MAX_CLOSED_TABS = 25;
export const MAX_RECENT_SITES = 12;

interface TabRecord {
  id: TabId;
  spaceId: SpaceId;
  url: string | null;
  title: string;
  favicon: string | null;
  pinned: boolean;
  lifecycle: TabLifecycle;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  pageInstanceId: number;
  navigationEpoch: number;
  failure: TabFailure | null;
  notice: TabNotice | null;
  /** URL of the main-frame navigation in flight, used to discard failures of superseded loads. */
  pendingUrl: string | null;
  /** Identity of the live webContents bound to this tab; events from any other source are stale. */
  webContentsId: number | null;
}

interface SpaceRecord {
  id: SpaceId;
  name: string;
  pinnedTabIds: TabId[];
  tabIds: TabId[];
  activeTabId: TabId | null;
}

export interface ClosedTab {
  url: string;
  title: string;
  favicon: string | null;
  spaceId: SpaceId;
  pinned: boolean;
  index: number;
}

/** Lifecycle facts reported by a live webContents. Main stamps each with its source. */
export type LifecycleEvent =
  | { type: "navigation-started"; url: string }
  | { type: "navigation-committed"; url: string }
  | { type: "same-document-navigation"; url: string }
  | { type: "loading-changed"; loading: boolean }
  | { type: "title-updated"; title: string }
  | { type: "favicon-updated"; favicon: string | null; pageInstanceId: number }
  | { type: "history-changed"; canGoBack: boolean; canGoForward: boolean }
  | { type: "load-failed"; url: string; code: number; description: string }
  | { type: "crashed"; reason: string }
  | { type: "notice"; notice: TabNotice };

export type LifecycleRejection = "unknown-tab" | "stale-source" | "stale-document" | "superseded";

/**
 * The document a tab shows: the identity that page capture and later generations attach to.
 * A committed cross-document navigation starts a new page instance; a meaningful same-document
 * route advances the navigation epoch (SYSTEM.md "Tab lifecycle and concurrency").
 */
export interface TabDocument {
  tabId: TabId;
  pageInstanceId: number;
  navigationEpoch: number;
  url: string | null;
  lifecycle: TabLifecycle;
}

export const tabDocument = (tab: {
  id: TabId;
  pageInstanceId: number;
  navigationEpoch: number;
  url: string | null;
  lifecycle: TabLifecycle;
}): TabDocument => ({
  tabId: tab.id,
  pageInstanceId: tab.pageInstanceId,
  navigationEpoch: tab.navigationEpoch,
  url: tab.url,
  lifecycle: tab.lifecycle,
});

export interface CreateTabOptions {
  spaceId?: SpaceId;
  url?: string | null;
  title?: string;
  favicon?: string | null;
  pinned?: boolean;
  activate?: boolean;
  afterTabId?: TabId;
  lifecycle?: TabLifecycle;
}

const fail = (code: MorphErrorCode, message: string): never => {
  throw new MorphError({ code, message, source: "desktop", retryable: false });
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/**
 * Authoritative browser organization and tab lifecycle state (SYSTEM.md "Tab lifecycle").
 * Pure: no Electron. Electron main owns the single instance and maps tabs to native views.
 */
export class BrowserModel {
  private revision = 0;
  private pageInstanceCounter = 0;
  private activeSpaceId: SpaceId;
  private readonly spaces: SpaceRecord[] = [];
  private readonly tabs = new Map<TabId, TabRecord>();
  private favorites: Favorite[] = [];
  private recentSites: RecentSite[] = [];
  private readonly closed: ClosedTab[] = [];

  constructor(
    private readonly ids: IdFactory = randomIds,
    firstSpaceName = "Personal",
  ) {
    const space = this.newSpace(firstSpaceName);
    this.activeSpaceId = space.id;
  }

  // ---------- reads ----------

  get currentRevision(): number {
    return this.revision;
  }

  get activeSpace(): Readonly<SpaceRecord> {
    return this.space(this.activeSpaceId);
  }

  get activeTabId(): TabId | null {
    return this.activeSpace.activeTabId;
  }

  hasTab(tabId: string): tabId is TabId {
    return this.tabs.has(tabId);
  }

  tab(tabId: TabId): Readonly<TabRecord> {
    return this.tabs.get(tabId) ?? fail("browser.unknown_tab", "Unknown tab");
  }

  /** The document a tab shows now, or null for an unknown tab. */
  document(tabId: string): TabDocument | null {
    const tab = this.tabs.get(tabId as TabId);
    return tab ? tabDocument(tab) : null;
  }

  /** Every open tab's current document, across spaces. */
  documents(): TabDocument[] {
    return [...this.tabs.values()].map(tabDocument);
  }

  space(spaceId: SpaceId): Readonly<SpaceRecord> {
    return (
      this.spaces.find((s) => s.id === spaceId) ?? fail("browser.unknown_space", "Unknown space")
    );
  }

  spaceIds(): SpaceId[] {
    return this.spaces.map((s) => s.id);
  }

  /** Pinned tabs first, then ordinary tabs: the visual order of a space. */
  orderedTabIds(spaceId: SpaceId = this.activeSpaceId): TabId[] {
    const space = this.space(spaceId);
    return [...space.pinnedTabIds, ...space.tabIds];
  }

  favorite(favoriteId: FavoriteId): Readonly<Favorite> {
    return (
      this.favorites.find((f) => f.id === favoriteId) ??
      fail("browser.unknown_favorite", "Unknown favorite")
    );
  }

  closedCount(): number {
    return this.closed.length;
  }

  snapshot(): BrowserSnapshot {
    return {
      revision: this.revision,
      activeSpaceId: this.activeSpaceId,
      spaces: this.spaces.map((s) => ({
        id: s.id,
        name: s.name,
        pinnedTabIds: [...s.pinnedTabIds],
        tabIds: [...s.tabIds],
        activeTabId: s.activeTabId,
      })),
      tabs: [...this.tabs.values()].map(toSnapshot),
      favorites: this.favorites.map((f) => ({ ...f })),
      recentSites: this.recentSites.map((r) => ({ ...r })),
      closedTabCount: this.closed.length,
    };
  }

  // ---------- spaces ----------

  createSpace(name?: string): SpaceId {
    const space = this.newSpace(name ?? this.nextSpaceName());
    this.touch();
    return space.id;
  }

  renameSpace(spaceId: SpaceId, name: string): void {
    const space = this.mutableSpace(spaceId);
    const trimmed = name.trim();
    if (!trimmed) fail("browser.invalid_operation", "Space name cannot be empty");
    space.name = trimmed;
    this.touch();
  }

  selectSpace(spaceId: SpaceId): void {
    this.space(spaceId);
    if (this.activeSpaceId === spaceId) return;
    this.activeSpaceId = spaceId;
    this.touch();
  }

  reorderSpace(spaceId: SpaceId, index: number): void {
    const from = this.spaces.findIndex((s) => s.id === spaceId);
    if (from < 0) fail("browser.unknown_space", "Unknown space");
    const [space] = this.spaces.splice(from, 1);
    this.spaces.splice(clamp(index, 0, this.spaces.length), 0, space as SpaceRecord);
    this.touch();
  }

  /** Deletes a space; its tabs go to the recently closed list so they can be reopened. */
  deleteSpace(spaceId: SpaceId): TabId[] {
    if (this.spaces.length <= 1)
      fail("browser.invalid_operation", "The last space cannot be deleted");
    const index = this.spaces.findIndex((s) => s.id === spaceId);
    if (index < 0) fail("browser.unknown_space", "Unknown space");
    const removed = this.orderedTabIds(spaceId);
    for (const tabId of removed) this.closeTab(tabId);
    this.spaces.splice(index, 1);
    if (this.activeSpaceId === spaceId) {
      this.activeSpaceId = (this.spaces[Math.max(0, index - 1)] as SpaceRecord).id;
    }
    this.touch();
    return removed;
  }

  // ---------- tabs ----------

  createTab(options: CreateTabOptions = {}): TabId {
    const spaceId = options.spaceId ?? this.activeSpaceId;
    const space = this.mutableSpace(spaceId);
    const url = options.url ?? null;
    if (url !== null && !isNavigableWebUrl(url))
      fail("browser.invalid_navigation", "Not a web URL");
    const tab: TabRecord = {
      id: this.ids("tab"),
      spaceId,
      url,
      title: options.title ?? "",
      favicon: options.favicon ?? null,
      pinned: options.pinned ?? false,
      lifecycle: options.lifecycle ?? (url ? "unloaded" : "new"),
      loading: false,
      canGoBack: false,
      canGoForward: false,
      pageInstanceId: 0,
      navigationEpoch: 0,
      failure: null,
      notice: null,
      pendingUrl: null,
      webContentsId: null,
    };
    this.tabs.set(tab.id, tab);
    const list = tab.pinned ? space.pinnedTabIds : space.tabIds;
    const after = options.afterTabId ? list.indexOf(options.afterTabId) : -1;
    if (after >= 0) list.splice(after + 1, 0, tab.id);
    else list.push(tab.id);
    if (options.activate !== false || space.activeTabId === null) {
      space.activeTabId = tab.id;
      if (options.activate !== false) this.activeSpaceId = spaceId;
    }
    this.touch();
    return tab.id;
  }

  selectTab(tabId: TabId): void {
    const tab = this.tab(tabId);
    const space = this.mutableSpace(tab.spaceId);
    if (space.activeTabId === tabId && this.activeSpaceId === tab.spaceId) return;
    space.activeTabId = tabId;
    this.activeSpaceId = tab.spaceId;
    this.touch();
  }

  /** Closes a tab, remembers it for reopening and selects the next tab (below, else above). */
  closeTab(tabId: TabId): void {
    const tab = this.tab(tabId);
    const space = this.mutableSpace(tab.spaceId);
    const order = this.orderedTabIds(space.id);
    const position = order.indexOf(tabId);
    const list = tab.pinned ? space.pinnedTabIds : space.tabIds;
    const index = list.indexOf(tabId);
    if (tab.url && isNavigableWebUrl(tab.url)) {
      this.closed.push({
        url: tab.url,
        title: tab.title,
        favicon: tab.favicon,
        spaceId: space.id,
        pinned: tab.pinned,
        index,
      });
      if (this.closed.length > MAX_CLOSED_TABS) this.closed.shift();
    }
    list.splice(index, 1);
    this.tabs.delete(tabId);
    if (space.activeTabId === tabId) {
      space.activeTabId = order[position + 1] ?? order[position - 1] ?? null;
    }
    this.touch();
  }

  /** Moves a tab within its space, into the pinned or ordinary section at the given index. */
  reorderTab(tabId: TabId, pinned: boolean, index: number): void {
    const tab = this.mutableTab(tabId);
    const space = this.mutableSpace(tab.spaceId);
    const from = tab.pinned ? space.pinnedTabIds : space.tabIds;
    from.splice(from.indexOf(tabId), 1);
    const to = pinned ? space.pinnedTabIds : space.tabIds;
    to.splice(clamp(index, 0, to.length), 0, tabId);
    tab.pinned = pinned;
    this.touch();
  }

  setPinned(tabId: TabId, pinned: boolean): void {
    const tab = this.tab(tabId);
    if (tab.pinned === pinned) return;
    const space = this.space(tab.spaceId);
    this.reorderTab(tabId, pinned, pinned ? space.pinnedTabIds.length : 0);
  }

  duplicateTab(tabId: TabId): TabId {
    const source = this.tab(tabId);
    if (!source.url) fail("browser.invalid_operation", "A new tab has nothing to duplicate");
    return this.createTab({
      spaceId: source.spaceId,
      url: source.url,
      title: source.title,
      favicon: source.favicon,
      ...(source.pinned ? {} : { afterTabId: tabId }),
      activate: true,
    });
  }

  /** Reopens the most recently closed tab in its space (or the active one if it is gone). */
  reopenClosedTab(): TabId | null {
    const entry = this.closed.pop();
    if (!entry) return null;
    const spaceId = this.spaces.some((s) => s.id === entry.spaceId)
      ? entry.spaceId
      : this.activeSpaceId;
    const tabId = this.createTab({
      spaceId,
      url: entry.url,
      title: entry.title,
      favicon: entry.favicon,
      pinned: entry.pinned,
      activate: true,
    });
    const space = this.space(spaceId);
    const list = entry.pinned ? space.pinnedTabIds : space.tabIds;
    this.reorderTab(tabId, entry.pinned, Math.min(entry.index, list.length - 1));
    return tabId;
  }

  /** Moves a tab to another space without changing the selected space. */
  moveTabToSpace(tabId: TabId, spaceId: SpaceId): void {
    const tab = this.mutableTab(tabId);
    if (tab.spaceId === spaceId) return;
    const target = this.mutableSpace(spaceId);
    const source = this.mutableSpace(tab.spaceId);
    const order = this.orderedTabIds(source.id);
    const position = order.indexOf(tabId);
    const from = tab.pinned ? source.pinnedTabIds : source.tabIds;
    from.splice(from.indexOf(tabId), 1);
    if (source.activeTabId === tabId) {
      source.activeTabId = order[position + 1] ?? order[position - 1] ?? null;
    }
    (tab.pinned ? target.pinnedTabIds : target.tabIds).push(tabId);
    tab.spaceId = spaceId;
    if (target.activeTabId === null) target.activeTabId = tabId;
    this.touch();
  }

  /** Main calls this when it starts a navigation itself (typed URL, reload, restore). */
  beginNavigation(tabId: TabId, url: string): void {
    const tab = this.mutableTab(tabId);
    tab.pendingUrl = url;
    tab.lifecycle = "loading";
    tab.loading = true;
    tab.failure = null;
    tab.notice = null;
    tab.url = url;
    this.touch();
  }

  bindWebContents(tabId: TabId, webContentsId: number | null): void {
    const tab = this.mutableTab(tabId);
    tab.webContentsId = webContentsId;
    if (webContentsId === null && tab.lifecycle !== "new") {
      tab.lifecycle = tab.url ? "unloaded" : "new";
      tab.loading = false;
      tab.canGoBack = false;
      tab.canGoForward = false;
      tab.pendingUrl = null;
    }
    this.touch();
  }

  dismissNotice(tabId: TabId): void {
    const tab = this.mutableTab(tabId);
    if (!tab.notice) return;
    tab.notice = null;
    this.touch();
  }

  /**
   * Applies a lifecycle fact from a live webContents. Rejects events from a closed tab, a
   * replaced webContents, an older document, or a superseded navigation, so stale events never
   * modify an unrelated or newly navigated tab (SYSTEM.md "Tab lifecycle and concurrency").
   */
  applyLifecycle(
    tabId: string,
    source: { webContentsId: number },
    event: LifecycleEvent,
  ): { applied: true } | { applied: false; reason: LifecycleRejection } {
    const tab = this.tabs.get(tabId);
    if (!tab) return { applied: false, reason: "unknown-tab" };
    if (tab.webContentsId !== source.webContentsId)
      return { applied: false, reason: "stale-source" };

    switch (event.type) {
      case "navigation-started":
        tab.pendingUrl = event.url;
        tab.lifecycle = "loading";
        tab.failure = null;
        break;
      case "navigation-committed":
        tab.url = event.url;
        tab.pendingUrl = null;
        tab.pageInstanceId = ++this.pageInstanceCounter;
        tab.navigationEpoch += 1;
        tab.title = "";
        tab.favicon = null;
        tab.failure = null;
        tab.notice = null;
        tab.lifecycle = tab.loading ? "loading" : "ready";
        this.recordVisit(event.url);
        break;
      case "same-document-navigation":
        if (!isFragmentOnlyChange(tab.url, event.url)) tab.navigationEpoch += 1;
        tab.url = event.url;
        this.recordVisit(event.url);
        break;
      case "loading-changed":
        tab.loading = event.loading;
        if (event.loading && tab.lifecycle !== "failed") tab.lifecycle = "loading";
        if (!event.loading && tab.lifecycle === "loading") tab.lifecycle = "ready";
        break;
      case "title-updated":
        tab.title = event.title.slice(0, 1024);
        if (tab.url) this.updateRecent(tab.url, { title: tab.title });
        break;
      case "favicon-updated":
        if (event.pageInstanceId !== tab.pageInstanceId)
          return { applied: false, reason: "stale-document" };
        tab.favicon = event.favicon;
        if (tab.url) this.updateRecent(tab.url, { favicon: tab.favicon });
        break;
      case "history-changed":
        tab.canGoBack = event.canGoBack;
        tab.canGoForward = event.canGoForward;
        break;
      case "load-failed":
        if (tab.pendingUrl !== null ? tab.pendingUrl !== event.url : tab.url !== event.url)
          return { applied: false, reason: "superseded" };
        tab.lifecycle = "failed";
        tab.loading = false;
        tab.pendingUrl = null;
        tab.failure = {
          kind: "load-failed",
          code: event.code,
          description: event.description.slice(0, 512),
          url: event.url,
        };
        break;
      case "crashed":
        tab.lifecycle = "crashed";
        tab.loading = false;
        tab.failure = {
          kind: "crashed",
          code: 0,
          description: event.reason.slice(0, 512),
          url: tab.url ?? "",
        };
        break;
      case "notice":
        tab.notice = event.notice;
        break;
    }
    this.touch();
    return { applied: true };
  }

  // ---------- favorites and recent sites ----------

  addFavorite(tabId: TabId): FavoriteId {
    const tab = this.tab(tabId);
    if (!tab.url || !isNavigableWebUrl(tab.url))
      fail("browser.invalid_operation", "Only web pages can be favorites");
    const url = tab.url as string;
    const existing = this.favorites.find((f) => f.url === url);
    if (existing) return existing.id;
    const favorite: Favorite = {
      id: this.ids("fav"),
      url,
      title: tab.title,
      favicon: tab.favicon,
    };
    this.favorites.push(favorite);
    this.touch();
    return favorite.id;
  }

  removeFavorite(favoriteId: FavoriteId): void {
    this.favorite(favoriteId);
    this.favorites = this.favorites.filter((f) => f.id !== favoriteId);
    this.touch();
  }

  /** Finds a tab in the active space already showing the favorite's URL. */
  findTabForUrl(url: string, spaceId: SpaceId = this.activeSpaceId): TabId | null {
    return this.orderedTabIds(spaceId).find((id) => this.tabs.get(id)?.url === url) ?? null;
  }

  clearRecentSites(): void {
    this.recentSites = [];
    this.touch();
  }

  // ---------- persistence support ----------

  /** Rebuilds state from validated persisted data. Used only at startup. */
  static restore(
    data: {
      activeSpaceId: SpaceId;
      spaces: {
        id: SpaceId;
        name: string;
        activeTabId: TabId | null;
        tabs: {
          id: TabId;
          url: string | null;
          title: string;
          favicon: string | null;
          pinned: boolean;
        }[];
      }[];
      favorites: Favorite[];
      recentSites: RecentSite[];
    },
    ids: IdFactory = randomIds,
  ): BrowserModel {
    const model = new BrowserModel(ids);
    model.spaces.length = 0;
    for (const persisted of data.spaces) {
      const space: SpaceRecord = {
        id: persisted.id,
        name: persisted.name,
        pinnedTabIds: [],
        tabIds: [],
        activeTabId: null,
      };
      model.spaces.push(space);
      for (const t of persisted.tabs) {
        const url = t.url && isNavigableWebUrl(t.url) ? t.url : null;
        model.tabs.set(t.id, {
          id: t.id,
          spaceId: space.id,
          url,
          title: t.title,
          favicon: t.favicon,
          pinned: t.pinned,
          lifecycle: url ? "unloaded" : "new",
          loading: false,
          canGoBack: false,
          canGoForward: false,
          pageInstanceId: 0,
          navigationEpoch: 0,
          failure: null,
          notice: null,
          pendingUrl: null,
          webContentsId: null,
        });
        (t.pinned ? space.pinnedTabIds : space.tabIds).push(t.id);
      }
      const order = [...space.pinnedTabIds, ...space.tabIds];
      space.activeTabId =
        persisted.activeTabId && order.includes(persisted.activeTabId)
          ? persisted.activeTabId
          : (order[0] ?? null);
    }
    model.activeSpaceId = model.spaces.some((s) => s.id === data.activeSpaceId)
      ? data.activeSpaceId
      : (model.spaces[0] as SpaceRecord).id;
    model.favorites = data.favorites.map((f) => ({ ...f }));
    model.recentSites = data.recentSites.slice(0, MAX_RECENT_SITES).map((r) => ({ ...r }));
    return model;
  }

  // ---------- internals ----------

  private recordVisit(url: string): void {
    if (!isNavigableWebUrl(url)) return;
    const previous = this.recentSites.find((r) => r.url === url);
    this.recentSites = [
      {
        url,
        title: previous?.title ?? "",
        favicon: previous?.favicon ?? null,
        visitedAt: Date.now(),
      },
      ...this.recentSites.filter((r) => r.url !== url),
    ].slice(0, MAX_RECENT_SITES);
  }

  private updateRecent(url: string, patch: { title?: string; favicon?: string | null }): void {
    const entry = this.recentSites.find((r) => r.url === url);
    if (!entry) return;
    if (patch.title !== undefined && patch.title) entry.title = patch.title;
    if (patch.favicon !== undefined) entry.favicon = patch.favicon;
  }

  private newSpace(name: string): SpaceRecord {
    const space: SpaceRecord = {
      id: this.ids("space"),
      name,
      pinnedTabIds: [],
      tabIds: [],
      activeTabId: null,
    };
    this.spaces.push(space);
    return space;
  }

  private nextSpaceName(): string {
    let n = this.spaces.length + 1;
    while (this.spaces.some((s) => s.name === `Space ${n}`)) n += 1;
    return `Space ${n}`;
  }

  private mutableTab(tabId: TabId): TabRecord {
    return this.tabs.get(tabId) ?? fail("browser.unknown_tab", "Unknown tab");
  }

  private mutableSpace(spaceId: SpaceId): SpaceRecord {
    return (
      this.spaces.find((s) => s.id === spaceId) ?? fail("browser.unknown_space", "Unknown space")
    );
  }

  private touch(): void {
    this.revision += 1;
  }
}

function toSnapshot(tab: TabRecord): TabSnapshot {
  return {
    id: tab.id,
    spaceId: tab.spaceId,
    url: tab.url,
    title: tab.title,
    favicon: tab.favicon,
    pinned: tab.pinned,
    lifecycle: tab.lifecycle,
    loading: tab.loading,
    canGoBack: tab.canGoBack,
    canGoForward: tab.canGoForward,
    pageInstanceId: tab.pageInstanceId,
    navigationEpoch: tab.navigationEpoch,
    failure: tab.failure,
    notice: tab.notice,
  };
}
