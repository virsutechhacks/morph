import {
  BrowserModel,
  type BrowserSessionRepository,
  describeRejection,
  isNavigableWebUrl,
  type LifecycleEvent,
  resolveNavigationInput,
  selectRestorable,
  serializeSession,
  urlScheme,
} from "@morph/browser-core";
import {
  type BrowserCommandResult,
  type BrowserPreferences,
  type BrowserSnapshot,
  type CanvasBounds,
  MorphError,
  type MorphErrorCode,
  type ParsedBrowserCommand,
  type ShellOverlay,
  type SpaceId,
  type TabId,
  type TabSnapshot,
} from "@morph/contracts";
import {
  type BrowserWindow,
  dialog,
  type Rectangle,
  type Session,
  type WebContents,
  WebContentsView,
} from "electron";
import { loadFavicon } from "./favicon.js";

const CANVAS_BORDER = 1;
/** Matches the trusted canvas frame (design token radius.canvas, P14E). */
const CANVAS_RADIUS = 14;
const POPUP_LIMIT = 3;
const POPUP_WINDOW_MS = 10_000;
/** Chromium net::ERR_ABORTED: a navigation superseded or cancelled, not a failure to show. */
const ERR_ABORTED = -3;

const fail = (code: MorphErrorCode, message: string): never => {
  throw new MorphError({ code, message, source: "desktop", retryable: false });
};

/** A tab's current document as capture sees it (AD-42). */
export interface CapturePage {
  tabId: TabId;
  pageInstanceId: number;
  navigationEpoch: number;
  url: string;
  lifecycle: TabSnapshot["lifecycle"];
  /** The tab's live web contents; null when the tab is unloaded or its renderer is gone. */
  contents: WebContents | null;
}

export interface ControllerDeps {
  session: Session;
  repository: BrowserSessionRepository;
  preferences: () => BrowserPreferences;
  onSnapshot: (snapshot: BrowserSnapshot) => void;
}

/**
 * Electron-main browser authority (BOUNDARIES.md "Browser state"). Owns the BrowserModel, one
 * WebContentsView per live tab, native view attachment, bounds and visibility. Only the active
 * tab's view is attached to the window, and only while no shell overlay covers the canvas.
 */
export class BrowserController {
  private model: BrowserModel;
  private readonly views = new Map<TabId, WebContentsView>();
  private readonly popupTimes = new Map<TabId, number[]>();
  private window: BrowserWindow | null = null;
  private attached: WebContentsView | null = null;
  private canvas: CanvasBounds | null = null;
  private overlays: ShellOverlay[] = [];
  private fullscreenTabId: TabId | null = null;
  private readonly morphViews = new Map<TabId, number>();
  private modeRevision = 0;
  private snapshotQueued = false;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(private readonly deps: ControllerDeps) {
    const saved = deps.repository.load();
    this.model = saved
      ? BrowserModel.restore(selectRestorable(saved, deps.preferences().startup.restore))
      : new BrowserModel();
  }

  // ---------- window ----------

  attachWindow(window: BrowserWindow): void {
    this.window = window;
    window.on("resize", () => this.sync());
    window.on("leave-full-screen", () => {
      if (this.fullscreenTabId)
        this.views
          .get(this.fullscreenTabId)
          ?.webContents.executeJavaScript(
            "document.fullscreenElement && document.exitFullscreen()",
            false,
          )
          .catch(() => {});
    });
    this.ensureLoaded(this.model.activeTabId);
    this.changed();
  }

  /** The window is closing: release every native view. Tabs keep their metadata as unloaded. */
  detachWindow(): void {
    for (const tabId of [...this.views.keys()]) this.destroyView(tabId);
    this.attached = null;
    this.window = null;
    this.canvas = null;
    this.overlays = [];
    this.changed();
  }

  snapshot(): BrowserSnapshot {
    const snapshot = this.model.snapshot();
    snapshot.revision += this.modeRevision;
    for (const tab of snapshot.tabs) tab.viewMode = this.isMorph(tab.id) ? "morph" : "original";
    return snapshot;
  }

  isMorph(tabId: TabId) {
    return (
      this.morphViews.has(tabId) &&
      this.morphViews.get(tabId) === this.model.document(tabId)?.navigationEpoch
    );
  }

  setMorph(tabId: TabId, enabled: boolean) {
    if (tabId !== this.activeTabId)
      return fail("browser.invalid_operation", "Select the source tab first.");
    const tab = this.tabInfo(tabId);
    if (enabled && (tab.lifecycle !== "ready" || this.fullscreenTabId === tabId))
      return fail("capture.not_ready", "Wait for the page to finish loading and leave fullscreen.");
    if (enabled) this.morphViews.set(tabId, tab.navigationEpoch);
    else this.morphViews.delete(tabId);
    this.modeRevision++;
    this.changed();
  }

  get activeTabId(): TabId | null {
    return this.model.activeTabId;
  }

  tabInfo(tabId: TabId): TabSnapshot {
    const snapshot = this.model.snapshot().tabs.find((tab) => tab.id === tabId);
    if (!snapshot) return fail("browser.unknown_tab", "Unknown tab");
    return snapshot;
  }

  /** The document a tab shows now, for capture; null for an unknown tab. */
  capturePage(tabId: TabId): CapturePage | null {
    const document = this.model.document(tabId);
    if (!document) return null;
    return { ...document, url: document.url ?? "", contents: this.liveContents(tabId) };
  }

  spaces() {
    return this.snapshot().spaces;
  }

  /** Canvas rectangle measured by the trusted renderer. */
  setCanvasBounds(bounds: CanvasBounds): void {
    this.canvas = bounds;
    this.sync();
  }

  /** Shell overlays covering the canvas: the native view is detached while any is open. */
  setOverlays(overlays: ShellOverlay[]): void {
    this.overlays = [...new Set(overlays)];
    this.sync();
  }

  /**
   * A still frame of the attached page, so the shell can keep it visible (dimmed) beneath an
   * overlay while the native view is detached. Only the attached view is ever captured.
   */
  async captureBackdrop(): Promise<string | null> {
    const view = this.attached;
    if (!view || view.webContents.isDestroyed()) return null;
    const image = await view.webContents.capturePage();
    if (image.isEmpty()) return null;
    const jpeg = image.toJPEG(80).toString("base64");
    return jpeg.length < 15_000_000 ? `data:image/jpeg;base64,${jpeg}` : null;
  }

  // ---------- commands ----------

  async execute(command: ParsedBrowserCommand): Promise<BrowserCommandResult> {
    let createdId: string | null = null;
    let focusPage = false;
    const m = this.model;
    switch (command.type) {
      case "tab.create": {
        const url = command.input ? this.resolve(command.input) : null;
        const tabId = m.createTab({
          ...(command.spaceId ? { spaceId: command.spaceId } : {}),
          activate: command.activate,
          url: null,
        });
        if (url) this.load(tabId, url);
        createdId = tabId;
        focusPage = url !== null;
        break;
      }
      case "tab.select":
        m.selectTab(command.tabId);
        this.ensureLoaded(command.tabId);
        break;
      case "tab.close":
        this.closeTab(command.tabId);
        break;
      case "tab.reorder":
        m.reorderTab(command.tabId, command.pinned, command.index);
        break;
      case "tab.set-pinned":
        m.setPinned(command.tabId, command.pinned);
        break;
      case "tab.duplicate":
        createdId = m.duplicateTab(command.tabId);
        this.ensureLoaded(createdId);
        break;
      case "tab.reopen-closed": {
        const tabId = m.reopenClosedTab();
        if (!tabId) fail("browser.invalid_operation", "There are no recently closed tabs");
        createdId = tabId;
        this.ensureLoaded(tabId);
        break;
      }
      case "tab.move-to-space":
        m.moveTabToSpace(command.tabId, command.spaceId);
        break;
      case "tab.navigate":
        m.tab(command.tabId);
        this.load(command.tabId, this.resolve(command.input));
        focusPage = true;
        break;
      case "tab.back":
        this.liveContents(command.tabId)?.navigationHistory.goBack();
        break;
      case "tab.forward":
        this.liveContents(command.tabId)?.navigationHistory.goForward();
        break;
      case "tab.reload":
        this.reload(command.tabId);
        break;
      case "tab.stop":
        this.liveContents(command.tabId)?.stop();
        break;
      case "tab.dismiss-notice":
        m.dismissNotice(command.tabId);
        break;
      case "space.create":
        createdId = m.createSpace(command.name);
        m.selectSpace(createdId);
        break;
      case "space.rename":
        m.renameSpace(command.spaceId, command.name);
        break;
      case "space.select":
        m.selectSpace(command.spaceId);
        this.ensureLoaded(m.activeTabId);
        break;
      case "space.reorder":
        m.reorderSpace(command.spaceId, command.index);
        break;
      case "space.delete":
        await this.deleteSpace(command.spaceId);
        break;
      case "favorite.add":
        createdId = null;
        m.addFavorite(command.tabId);
        break;
      case "favorite.remove":
        m.removeFavorite(command.favoriteId);
        break;
      case "favorite.open": {
        const favorite = m.favorite(command.favoriteId);
        const existing = m.findTabForUrl(favorite.url);
        if (existing) {
          m.selectTab(existing);
          this.ensureLoaded(existing);
        } else {
          const tabId = m.createTab({
            url: null,
            title: favorite.title,
            favicon: favorite.favicon,
          });
          this.load(tabId, favorite.url);
          createdId = tabId;
        }
        break;
      }
      case "recent.clear":
        m.clearRecentSites();
        break;
    }
    this.changed();
    if (focusPage) this.focusActivePage();
    return { revision: m.currentRevision + this.modeRevision, createdId };
  }

  /** Native confirmation before deleting a space that still has tabs. */
  async deleteSpace(spaceId: SpaceId): Promise<void> {
    const space = this.model.space(spaceId);
    const count = space.pinnedTabIds.length + space.tabIds.length;
    if (count > 0 && this.window) {
      const { response } = await dialog.showMessageBox(this.window, {
        type: "warning",
        message: `Delete “${space.name}”?`,
        detail: `Its ${count} ${count === 1 ? "tab" : "tabs"} will close. You can reopen closed tabs with ⇧⌘T.`,
        buttons: ["Delete Space", "Cancel"],
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0) return;
    }
    const removed = this.model.deleteSpace(spaceId);
    for (const tabId of removed) this.destroyView(tabId);
    this.ensureLoaded(this.model.activeTabId);
    this.changed();
  }

  closeTab(tabId: TabId): void {
    this.model.closeTab(tabId);
    this.destroyView(tabId);
    this.ensureLoaded(this.model.activeTabId);
    this.changed();
  }

  selectRelative(offset: number): void {
    const order = this.model.orderedTabIds();
    const current = this.model.activeTabId;
    if (order.length === 0) return;
    const index = current ? order.indexOf(current) : -1;
    const next = order[(index + offset + order.length) % order.length] as TabId;
    this.model.selectTab(next);
    this.ensureLoaded(next);
    this.changed();
  }

  selectIndex(index: number): void {
    const order = this.model.orderedTabIds();
    const target = index < 0 ? order.at(-1) : order[index];
    if (!target) return;
    this.model.selectTab(target);
    this.ensureLoaded(target);
    this.changed();
  }

  zoomActive(delta: number | null): void {
    const contents = this.liveContents(this.model.activeTabId);
    if (!contents) return;
    contents.setZoomLevel(
      delta === null ? 0 : Math.max(-3, Math.min(5, contents.getZoomLevel() + delta)),
    );
  }

  /** Persist now (called on quit). */
  flush(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.deps.repository.save(serializeSession(this.model));
  }

  // ---------- native views ----------

  private resolve(input: string): string {
    const target = resolveNavigationInput(input, this.deps.preferences().search.engine);
    if (target.kind === "rejected")
      return fail("browser.invalid_navigation", describeRejection(target));
    return target.url;
  }

  private load(tabId: TabId, url: string): void {
    const view = this.ensureView(tabId);
    this.model.beginNavigation(tabId, url);
    view.webContents.loadURL(url).catch(() => {
      // Failures arrive as did-fail-load and are applied with stale-event guards.
    });
  }

  private ensureLoaded(tabId: TabId | null): void {
    if (!tabId) return;
    const tab = this.model.tab(tabId);
    if (tab.lifecycle === "unloaded" && tab.url) this.load(tabId, tab.url);
  }

  private reload(tabId: TabId): void {
    const tab = this.model.tab(tabId);
    if (tab.lifecycle === "crashed") {
      this.destroyView(tabId);
      if (tab.url) this.load(tabId, tab.url);
    } else if (tab.lifecycle === "failed" && tab.failure) {
      this.load(tabId, tab.failure.url);
    } else if (tab.lifecycle === "unloaded" && tab.url) {
      this.load(tabId, tab.url);
    } else {
      this.liveContents(tabId)?.reload();
    }
  }

  private liveContents(tabId: TabId | null) {
    if (!tabId) return null;
    this.model.tab(tabId);
    const view = this.views.get(tabId);
    return view && !view.webContents.isDestroyed() ? view.webContents : null;
  }

  private ensureView(tabId: TabId): WebContentsView {
    const existing = this.views.get(tabId);
    if (existing && !existing.webContents.isDestroyed()) return existing;
    const view = new WebContentsView({
      webPreferences: {
        session: this.deps.session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        nodeIntegrationInWorker: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        navigateOnDragDrop: false,
        safeDialogs: true,
        spellcheck: false,
        autoplayPolicy: "document-user-activation-required",
      },
    });
    view.setBorderRadius(CANVAS_RADIUS - CANVAS_BORDER);
    view.setBackgroundColor("#FFFFFF");
    this.views.set(tabId, view);
    this.model.bindWebContents(tabId, view.webContents.id);
    this.bindEvents(tabId, view);
    return view;
  }

  private destroyView(tabId: TabId): void {
    const view = this.views.get(tabId);
    if (!view) return;
    this.morphViews.delete(tabId);
    this.views.delete(tabId);
    this.popupTimes.delete(tabId);
    if (this.attached === view) {
      // The window may already be destroyed when it closes; its child views go with it.
      if (this.window && !this.window.isDestroyed()) this.window.contentView.removeChildView(view);
      this.attached = null;
    }
    if (this.fullscreenTabId === tabId) this.fullscreenTabId = null;
    if (this.model.hasTab(tabId)) this.model.bindWebContents(tabId, null);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }

  private bindEvents(tabId: TabId, view: WebContentsView): void {
    const wc = view.webContents;
    const source = { webContentsId: wc.id };
    const apply = (event: LifecycleEvent) => {
      if (this.model.applyLifecycle(tabId, source, event).applied) this.changed();
    };
    const history = () =>
      apply({
        type: "history-changed",
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
      });
    const block = (url: string, kind: "blocked-navigation" | "blocked-popup") =>
      apply({
        type: "notice",
        notice: {
          kind,
          message: `Blocked ${kind === "blocked-popup" ? "a pop-up to" : "navigation to"} ${
            urlScheme(url) ? `a ${urlScheme(url)}:` : "a non-web"
          } address. MORPH opens web pages only.`,
        },
      });

    wc.on("did-start-navigation", (details) => {
      if (details.isMainFrame && !details.isSameDocument)
        apply({ type: "navigation-started", url: details.url });
    });
    wc.on("did-navigate", (_event, url) => {
      apply({ type: "navigation-committed", url });
      history();
    });
    wc.on("did-navigate-in-page", (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      apply({ type: "same-document-navigation", url });
      history();
    });
    wc.on("did-start-loading", () => apply({ type: "loading-changed", loading: true }));
    wc.on("did-stop-loading", () => {
      apply({ type: "loading-changed", loading: false });
      history();
    });
    wc.on("page-title-updated", (_event, title) => apply({ type: "title-updated", title }));
    wc.on("page-favicon-updated", (_event, favicons) => {
      if (!this.model.hasTab(tabId)) return;
      const pageInstanceId = this.model.tab(tabId).pageInstanceId;
      void loadFavicon(this.deps.session, favicons).then((favicon) =>
        apply({ type: "favicon-updated", favicon, pageInstanceId }),
      );
    });
    wc.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === ERR_ABORTED) return;
      apply({ type: "load-failed", url, code, description });
      this.sync();
    });
    wc.on("render-process-gone", (_event, details) => {
      if (details.reason === "clean-exit") return;
      apply({ type: "crashed", reason: details.reason });
    });
    wc.on("will-navigate", (event) => {
      if (!isNavigableWebUrl(event.url)) {
        event.preventDefault();
        block(event.url, "blocked-navigation");
      }
    });
    wc.on("will-redirect", (event) => {
      if (event.isMainFrame && !isNavigableWebUrl(event.url)) {
        event.preventDefault();
        block(event.url, "blocked-navigation");
      }
    });
    wc.on("will-attach-webview", (event) => event.preventDefault());
    wc.setWindowOpenHandler(({ url, disposition }) => {
      if (!isNavigableWebUrl(url)) {
        block(url, "blocked-popup");
        return { action: "deny" };
      }
      if (!this.allowPopup(tabId)) {
        apply({
          type: "notice",
          notice: {
            kind: "blocked-popup",
            message: "Blocked pop-ups from this page after it opened several tabs.",
          },
        });
        return { action: "deny" };
      }
      if (!this.model.hasTab(tabId)) return { action: "deny" };
      const opener = this.model.tab(tabId);
      const created = this.model.createTab({
        spaceId: opener.spaceId,
        url: null,
        activate: disposition !== "background-tab",
        ...(opener.pinned ? {} : { afterTabId: tabId }),
      });
      this.load(created, url);
      this.changed();
      return { action: "deny" };
    });
    wc.on("enter-html-full-screen", () => {
      this.fullscreenTabId = tabId;
      this.window?.setFullScreen(true);
      this.sync();
    });
    wc.on("leave-html-full-screen", () => {
      if (this.fullscreenTabId !== tabId) return;
      this.fullscreenTabId = null;
      this.window?.setFullScreen(false);
      this.sync();
    });
  }

  /** Websites may open at most a few tabs in a short window; floods are blocked and reported. */
  private allowPopup(tabId: TabId): boolean {
    const now = Date.now();
    const recent = (this.popupTimes.get(tabId) ?? []).filter((t) => now - t < POPUP_WINDOW_MS);
    if (recent.length >= POPUP_LIMIT) return false;
    recent.push(now);
    this.popupTimes.set(tabId, recent);
    return true;
  }

  notifyBlockedDownload(webContentsId: number): void {
    for (const [tabId, view] of this.views) {
      if (view.webContents.id !== webContentsId) continue;
      this.model.applyLifecycle(
        tabId,
        { webContentsId },
        {
          type: "notice",
          notice: {
            kind: "blocked-download",
            message: "Downloads are not supported in this version of MORPH.",
          },
        },
      );
      this.changed();
    }
  }

  private focusActivePage(): void {
    const view = this.attached;
    if (view && !view.webContents.isDestroyed()) view.webContents.focus();
  }

  /** Attaches exactly the view that should be visible and fits it to the measured canvas. */
  private sync(): void {
    const window = this.window;
    if (!window || window.isDestroyed()) return;
    const tabId = this.model.activeTabId;
    const tab = tabId ? this.model.tab(tabId) : null;
    const view = tabId ? this.views.get(tabId) : undefined;
    const fullscreen = tabId !== null && this.fullscreenTabId === tabId;
    const showable =
      tab !== null &&
      tabId !== null &&
      !this.isMorph(tabId) &&
      view !== undefined &&
      (tab.lifecycle === "loading" || tab.lifecycle === "ready") &&
      (fullscreen ||
        (this.overlays.length === 0 &&
          this.canvas !== null &&
          this.canvas.width > 2 &&
          this.canvas.height > 2));
    const want = showable ? (view as WebContentsView) : null;
    if (this.attached !== want) {
      if (this.attached) window.contentView.removeChildView(this.attached);
      if (want) window.contentView.addChildView(want);
      this.attached = want;
    }
    if (want) want.setBounds(fullscreen ? this.fullBounds(window) : this.canvasBounds(window));
  }

  private fullBounds(window: BrowserWindow): Rectangle {
    const [width = 0, height = 0] = window.getContentSize();
    return { x: 0, y: 0, width, height };
  }

  private canvasBounds(window: BrowserWindow): Rectangle {
    const [maxWidth = 0, maxHeight = 0] = window.getContentSize();
    const c = this.canvas as CanvasBounds;
    const x = Math.min(Math.max(Math.round(c.x) + CANVAS_BORDER, 0), maxWidth);
    const y = Math.min(Math.max(Math.round(c.y) + CANVAS_BORDER, 0), maxHeight);
    const width = Math.max(0, Math.min(Math.round(c.width) - 2 * CANVAS_BORDER, maxWidth - x));
    const height = Math.max(0, Math.min(Math.round(c.height) - 2 * CANVAS_BORDER, maxHeight - y));
    return { x, y, width, height };
  }

  // ---------- change propagation ----------

  private changed(): void {
    this.sync();
    if (!this.snapshotQueued) {
      this.snapshotQueued = true;
      setImmediate(() => {
        this.snapshotQueued = false;
        this.deps.onSnapshot(this.snapshot());
      });
    }
    if (!this.saveTimer) {
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        try {
          this.deps.repository.save(serializeSession(this.model));
        } catch {
          // Persistence is best effort; browsing continues.
        }
      }, 500);
    }
  }
}
