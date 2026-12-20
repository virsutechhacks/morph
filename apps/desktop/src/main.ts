import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { tabDocument } from "@morph/browser-core";
import {
  CAPTURE_WORLD_ID,
  CaptureService,
  documentEligibility,
  networkEligibility,
  targetedCaptureScript,
  urlEligibility,
} from "@morph/capture-engine";
import type { SnapshotInfo } from "@morph/contracts";
import {
  type AppInfo,
  appInfoSchema,
  MorphError,
  rawTargetedCaptureSchema,
  type TabId,
  type UiCommandEvent,
} from "@morph/contracts";
import { app, BrowserWindow, nativeTheme, safeStorage, session } from "electron";
import { AnalysisCoordinator } from "./analysis.js";
import { ApiSupervisor } from "./api-supervisor.js";
import { AutoMorph } from "./automorph.js";
import { browsingSession, configureBrowsingSession } from "./browser/browsing-session.js";
import { BrowserController } from "./browser/controller.js";
import {
  installApplicationMenu,
  type MenuDeps,
  showFavoriteMenu,
  showSpaceMenu,
  showTabMenu,
} from "./browser/menus.js";
import { JsonBrowserSessionRepository } from "./browser/session-store.js";
import { NetworkOriginTracker } from "./capture/network-origin.js";
import { LocalContext } from "./context.js";
import { CredentialStore } from "./credentials.js";
import { broadcast, handle, trustWebContents, untrustWebContents } from "./ipc.js";
import { isTrustedUrl } from "./ipc-security.js";
import { ObservationLeases } from "./leases.js";
import { MediaResolver, mediaLimits, retrieveImage } from "./media.js";
import { electronMediaPorts } from "./media-session.js";
import { MorphCoordinator } from "./morph.js";
import { APP_ORIGIN, devServerUrl, preloadPath, uiRoot } from "./paths.js";
import { JsonPreferencesRepository, PreferencesService } from "./preferences.js";
import { handleAppScheme, registerAppScheme } from "./protocol.js";
import { ReplayApi } from "./replay.js";
import { WorkspaceCoordinator } from "./workspace.js";

const MIN_WIDTH = 800;
const MIN_HEIGHT = 560;

app.setName("MORPH");
// Development/test isolation: never honoured in packaged builds.
if (!app.isPackaged && process.env.MORPH_USER_DATA_DIR) {
  app.setPath("userData", process.env.MORPH_USER_DATA_DIR);
}
registerAppScheme();
app.enableSandbox();
if (!app.requestSingleInstanceLock()) app.quit();

// The user's own Gateway key, encrypted with safeStorage in the profile (AD-09, AD-47).
const credentials = new CredentialStore(
  safeStorage,
  join(app.getPath("userData"), "gateway-credential.bin"),
  app.isPackaged,
);
const api = new ApiSupervisor(credentials);
// Development-only deterministic replay (P14D amendment). Never available in packaged builds.
const replayFile = app.isPackaged ? undefined : process.env.MORPH_REPLAY_FILE;
const morphApi = replayFile ? new ReplayApi(api, replayFile) : api;
let mainWindow: BrowserWindow | null = null;
let controller: BrowserController;
let preferences: PreferencesService;
let browsingContents: Electron.Session;
let networkOrigins: NetworkOriginTracker | null = null;
let capture: CaptureService;
let context: LocalContext;
let morph: MorphCoordinator;
let workspaces: WorkspaceCoordinator;
let leases: ObservationLeases;
let autoMorph: AutoMorph | undefined;
const analysis = new AnalysisCoordinator({
  inspect: (request) => context.inspect(request),
  current: (key) => context.valid(key),
  resolve: (reference) => context.resolves(reference),
  analyze: api.analyze,
  progress: (event) => broadcast("analysis:progress", event),
  eligible,
});
async function eligible({ key, url }: SnapshotInfo) {
  const tab = controller.capturePage(key.tabId);
  const contents = tab?.contents;
  const strict = { allowLoopback: false };
  if (
    !contents ||
    tab.url !== url ||
    urlEligibility(url, strict).length ||
    networkEligibility(networkOrigins?.facts(contents.id, url) ?? null, url, strict).length
  )
    return false;
  // Zero targets reuses the isolated extractor's eligibility pass without reading blocks
  // or replacing the captured revision or observation bindings.
  const raw: unknown = await contents.executeJavaScriptInIsolatedWorld(
    CAPTURE_WORLD_ID,
    [{ code: targetedCaptureScript([]) }],
    false,
  );
  if (typeof raw !== "string") return false;
  const page = rawTargetedCaptureSchema.parse(JSON.parse(raw));
  return (
    page.url === url &&
    !page.withheld &&
    !page.limits.length &&
    !documentEligibility(page.signals, page.contentType).length
  );
}

function hardenTrustedSession(): void {
  // The trusted UI needs no web permissions.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  const dev = devServerUrl();
  if (dev) {
    // Development only: Next dev server needs eval + HMR websocket on loopback.
    session.defaultSession.webRequest.onHeadersReceived(
      { urls: [`${dev}/*`] },
      (details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            "Content-Security-Policy": [
              `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws://127.0.0.1:*; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`,
            ],
          },
        });
      },
    );
  }
}

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => event.preventDefault());
  // Website views get their own navigation and window policy from the BrowserController.
  if (contents.session === browsingContents) {
    networkOrigins?.track(contents);
    return;
  }
  // Trusted shell: never opens windows and never leaves the app origin.
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    if (!isTrustedUrl(url)) event.preventDefault();
  });
});

function sendUi(event: UiCommandEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.focus();
  broadcast("ui:command", event);
}

const menuDeps: MenuDeps = {
  get controller() {
    return controller;
  },
  sendUi,
  window: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
};

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#151515" : "#F2F2F0",
    webPreferences: {
      preload: preloadPath(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  const id = win.webContents.id;
  trustWebContents(id);
  // Trusted UI geometry is measured in DIPs; it must never zoom.
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  win.webContents.on("zoom-changed", () => win.webContents.setZoomLevel(0));
  win.on("closed", () => {
    untrustWebContents(id);
    morph.close();
    workspaces.close();
    analysis.cancel();
    capture?.dispose();
    controller.detachWindow();
    mainWindow = null;
  });
  nativeTheme.on("updated", () => {
    if (!win.isDestroyed())
      win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#151515" : "#F2F2F0");
  });
  win.once("ready-to-show", () => win.show());
  void win.loadURL(devServerUrl() ?? `${APP_ORIGIN}/`);
  controller.attachWindow(win);
  mainWindow = win;
  return win;
}

const browserResult = async <T>(task: () => T | Promise<T>) => {
  return { ok: true as const, value: await task() };
};
/** Runs a side-effecting task and reports success with a null value. */
const done = async (task: () => unknown) => {
  await task();
  return { ok: true as const, value: null };
};

/**
 * F04 uses main-owned capture. Raw inspector IPC remains development only. Loopback fixtures are capturable only when a
 * development or test run opts in, never in a packaged build.
 */
function createCaptureService(): CaptureService {
  const page = (tabId: TabId) => controller.capturePage(tabId);
  return new CaptureService(
    {
      target: (tabId) => {
        const current = page(tabId);
        if (!current) return null;
        const { contents, ...target } = current;
        return contents ? target : { ...target, lifecycle: "unloaded" };
      },
      network: (tabId, url) => {
        const contents = page(tabId)?.contents;
        return contents && networkOrigins ? networkOrigins.facts(contents.id, url) : null;
      },
      run: (tabId, script) => {
        const contents = page(tabId)?.contents;
        if (!contents) return Promise.reject(new Error("The tab has no live page"));
        return contents.executeJavaScriptInIsolatedWorld(
          CAPTURE_WORLD_ID,
          [{ code: script }],
          false,
        );
      },
      now: () => performance.now(),
      clock: () => new Date(),
      randomId: () => randomBytes(16).toString("hex"),
    },
    {
      allowLoopback: !app.isPackaged && process.env.MORPH_CAPTURE_ALLOW_LOOPBACK === "1",
      onRetained: (graph) => {
        context.retain(graph);
        analysis.prune();
        morph?.prune();
        workspaces?.prune();
      },
      onForgotten: (tabId) => context.forget(tabId),
      onUpdate: (event) => {
        if (event.kind === "observation-changed" && !event.state.active) {
          leases?.ended(event.state.tabId);
          morph?.observationEnded(event.state.tabId, event.state.stopReason);
          workspaces?.observationEnded(event.state.tabId);
        }
        if (!app.isPackaged) broadcast("capture:updated", event);
      },
    },
  );
}

function autoMorphReady(): AutoMorph {
  if (!autoMorph) throw new Error("Auto Morph is not ready");
  return autoMorph;
}

function registerIpc(): void {
  handle("morph:command", (command) => done(() => morph.command(command)));
  handle("morph:media", async (request) => ({ ok: true, value: await morph.media(request) }));
  handle("workspace:command", (command) => done(() => workspaces.command(command)));
  handle("workspace:media", async (request) => ({
    ok: true,
    value: await workspaces.media(request),
  }));
  handle("workspace:list", () => ({ ok: true, value: workspaces.list() }));
  handle("app:get-info", () => {
    const info: AppInfo = appInfoSchema.parse({
      name: "MORPH",
      version: app.getVersion(),
      platform: process.platform,
      packaged: app.isPackaged,
      versions: {
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        node: process.versions.node,
      },
    });
    return { ok: true, value: info };
  });
  handle("theme:get", () => ({ ok: true, value: preferences.themeState }));
  handle("theme:set", (preference) => ({ ok: true, value: preferences.setTheme(preference) }));
  handle("api:get-state", () => ({ ok: true, value: morphApi.state }));
  // Status only. A change stops running generations, then reaches the API over its parent port.
  const credentialChanged = async () => {
    morph.interrupt("The Gateway credential changed. Start again when ready.");
    workspaces.interrupt("The Gateway credential changed. Refresh when ready.");
    await api.applyCredential();
  };
  handle("automorph:get", () => ({ ok: true, value: autoMorphReady().current }));
  handle("automorph:command", (command) => ({
    ok: true,
    value: autoMorphReady().command(command),
  }));
  handle("credential:status", () => ({ ok: true, value: credentials.status() }));
  handle("credential:set", async ({ key }) => {
    const value = credentials.save(key);
    await credentialChanged();
    return { ok: true as const, value };
  });
  handle("credential:remove", async () => {
    const value = credentials.remove();
    await credentialChanged();
    return { ok: true as const, value };
  });
  handle("browser:get-state", () => ({ ok: true, value: controller.snapshot() }));
  handle("browser:execute", (command) => browserResult(() => controller.execute(command)));
  handle("view:set-bounds", (bounds) => done(() => controller.setCanvasBounds(bounds)));
  handle("view:set-overlays", (overlays) => done(() => controller.setOverlays(overlays)));
  handle("view:capture-backdrop", async () => ({
    ok: true as const,
    value: await controller.captureBackdrop(),
  }));
  handle("menu:tab", ({ tabId }) => done(() => showTabMenu(menuDeps, tabId)));
  handle("menu:space", ({ spaceId }) => done(() => showSpaceMenu(menuDeps, spaceId)));
  handle("menu:favorite", ({ favoriteId }) => done(() => showFavoriteMenu(menuDeps, favoriteId)));
  handle("preferences:get", () => ({ ok: true, value: preferences.browser }));
  handle("preferences:set", (patch) => ({ ok: true, value: preferences.patchBrowser(patch) }));
  const captureAvailable = () => {
    if (app.isPackaged)
      throw new MorphError({
        code: "capture.unavailable",
        message: "The capture inspector is available only in development.",
        source: "desktop",
        retryable: false,
      });
  };
  handle("analysis:start", async (request) => {
    captureAvailable();
    return { ok: true as const, value: await analysis.start(request) };
  });
  handle("analysis:cancel", ({ generationId }) => {
    captureAvailable();
    return { ok: true as const, value: analysis.cancel(generationId) };
  });
  handle("context:status", async () => {
    captureAvailable();
    return { ok: true as const, value: await context.status() };
  });
  handle("context:inspect", async (request) => {
    captureAvailable();
    return { ok: true as const, value: await context.inspect(request) };
  });
  handle("capture:page", async (request) => {
    captureAvailable();
    return { ok: true as const, value: await capture.capture(request) };
  });
  handle("capture:cancel", ({ tabId }) => {
    captureAvailable();
    return { ok: true as const, value: { cancelled: capture.cancel(tabId) } };
  });
  handle("capture:observe", async (request) => {
    captureAvailable();
    return { ok: true as const, value: await capture.observe(request) };
  });
  handle("capture:load-more", async (request) => {
    captureAvailable();
    return { ok: true as const, value: await capture.loadMore(request) };
  });
  nativeTheme.on("updated", () => broadcast("theme:changed", preferences.themeState));
  preferences.onBrowserChanged((prefs) => broadcast("preferences:changed", prefs));
  morphApi.onChange((state) => {
    broadcast("api:state-changed", state);
    autoMorph?.observe(controller.snapshot());
  });
  autoMorphReady().onChanged((prefs) => broadcast("automorph:changed", prefs));
}

void app.whenReady().then(() => {
  hardenTrustedSession();
  if (!devServerUrl()) handleAppScheme(uiRoot());
  const userData = app.getPath("userData");
  preferences = new PreferencesService(
    new JsonPreferencesRepository(join(userData, "preferences.json")),
  );
  preferences.applyStoredTheme();
  browsingContents = configureBrowsingSession((webContentsId) =>
    controller.notifyBlockedDownload(webContentsId),
  );
  networkOrigins = new NetworkOriginTracker(browsingContents);
  context = new LocalContext(
    {
      directory: join(userData, "saved-evidence"),
      allowLoopback: !app.isPackaged && process.env.MORPH_CAPTURE_ALLOW_LOOPBACK === "1",
    },
    (key) => {
      const tab = controller.capturePage(key.tabId);
      const graph = capture.latest(key.tabId, key.pageInstanceId);
      return (
        !!tab?.contents &&
        tab.lifecycle === "ready" &&
        tab.pageInstanceId === key.pageInstanceId &&
        tab.navigationEpoch === key.navigationEpoch &&
        graph?.captureId === key.captureId &&
        graph.source.captureRevision === key.captureRevision
      );
    },
    (tabId) => {
      analysis.prune();
      morph?.prune();
      workspaces?.prune();
      if (!app.isPackaged) broadcast("context:changed", tabId);
    },
  );
  capture = createCaptureService();
  controller = new BrowserController({
    session: browsingContents,
    repository: new JsonBrowserSessionRepository(join(userData, "browser-session.json")),
    preferences: () => preferences.browser,
    onSnapshot: (snapshot) => {
      // Closed tabs, crashed renderers and changed documents end their captures in flight.
      capture.prune(snapshot.tabs.map(tabDocument));
      analysis.prune();
      morph?.prune();
      workspaces?.prune();
      autoMorph?.observe(snapshot);
      broadcast("browser:state-changed", snapshot);
    },
  });
  // Morph and workspaces share page observers through leases instead of superseding them.
  leases = new ObservationLeases(capture);
  const observe = leases.for("morph");
  const mediaPorts = electronMediaPorts(browsingSession().getUserAgent());
  // One resolver for Morph and workspaces: one bounded cache and one retrieval policy.
  const mediaResolver = new MediaResolver(mediaPorts);
  morph = new MorphCoordinator({
    browser: controller,
    context,
    capture: {
      capture: (request) => capture.capture(request),
      loadMore: (request) => capture.loadMore(request),
      cancel: (tabId) => capture.cancel(tabId),
      observe: observe.observe,
      latest: (tabId, pageInstanceId) => capture.latest(tabId, pageInstanceId),
    },
    api: morphApi,
    eligible,
    emit: (event) => {
      broadcast("morph:progress", event);
      autoMorph?.progress(event);
    },
    onEligible: (tabId) => autoMorph?.eligible(tabId),
    media: mediaResolver,
  });
  // Development-only media trace (P14D amendment): runs the production retrieval policy on given
  // addresses for diagnosis from a test harness. Never reachable from any renderer or package.
  if (!app.isPackaged && process.env.MORPH_MEDIA_TRACE === "1")
    Object.assign(globalThis, {
      __morphMediaTrace: (sources: string[]) =>
        Promise.all(
          sources.map((src) =>
            retrieveImage(src, mediaPorts, AbortSignal.timeout(mediaLimits.timeoutMs)).then(
              (image) => ({ src, status: "ready", width: image.width, height: image.height }),
              (error: Error) => ({ src, status: "unavailable", reason: error.message }),
            ),
          ),
        ),
    });
  autoMorph = new AutoMorph({
    load: () => preferences.autoMorph,
    save: (next) => preferences.setAutoMorph(next),
    browser: controller,
    morph,
    api: () => api.state,
    now: () => Date.now(),
    timer: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
  });
  workspaces = new WorkspaceCoordinator({
    browser: controller,
    title: (tabId) => controller.snapshot().tabs.find((t) => t.id === tabId)?.title ?? "",
    context,
    capture,
    leases,
    api,
    eligible,
    emit: (event) => broadcast("workspace:progress", event),
    media: mediaResolver,
  });
  registerIpc();
  installApplicationMenu(menuDeps);
  api.start();
  createWindow();
  app.on("activate", () => {
    if (!mainWindow) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
let closing = false;
app.on("before-quit", (event) => {
  if (closing || !context) return;
  event.preventDefault();
  closing = true;
  capture?.dispose();
  controller?.flush();
  analysis.cancel();
  api.stop();
  void context
    .close()
    .catch(() => performance.mark("morph.sqlite.close.failed"))
    .finally(() => app.quit());
});
