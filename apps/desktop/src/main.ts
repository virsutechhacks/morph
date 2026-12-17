import { type AppInfo, appInfoSchema } from "@morph/contracts";
import { app, BrowserWindow, nativeTheme, session, shell } from "electron";
import { ApiSupervisor } from "./api-supervisor.js";
import { broadcast, handle, trustWebContents, untrustWebContents } from "./ipc.js";
import { isTrustedUrl } from "./ipc-security.js";
import { APP_ORIGIN, devServerUrl, preloadPath, uiRoot } from "./paths.js";
import { handleAppScheme, registerAppScheme } from "./protocol.js";
import {
  applyThemePreference,
  currentThemeState,
  loadThemePreference,
  saveThemePreference,
} from "./theme-store.js";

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

const api = new ApiSupervisor();

function hardenSessions(): void {
  // Deny all permission requests by default; specific permissions need explicit approval.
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
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (!isTrustedUrl(url)) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    titleBarStyle: "hiddenInset",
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
  win.on("closed", () => untrustWebContents(id));
  win.once("ready-to-show", () => win.show());
  void win.loadURL(devServerUrl() ?? `${APP_ORIGIN}/`);
  return win;
}

function registerIpc(): void {
  handle("app:get-info", () => {
    const info: AppInfo = appInfoSchema.parse({
      name: "MORPH",
      version: app.getVersion(),
      platform: process.platform,
      packaged: app.isPackaged,
    });
    return { ok: true, value: info };
  });
  handle("theme:get", () => ({ ok: true, value: currentThemeState() }));
  handle("theme:set", (preference) => {
    saveThemePreference(preference);
    return { ok: true, value: applyThemePreference(preference) };
  });
  handle("api:get-state", () => ({ ok: true, value: api.state }));
  nativeTheme.on("updated", () => broadcast("theme:changed", currentThemeState()));
  api.onChange((state) => broadcast("api:state-changed", state));
}

void app.whenReady().then(() => {
  hardenSessions();
  if (!devServerUrl()) handleAppScheme(uiRoot());
  applyThemePreference(loadThemePreference());
  registerIpc();
  api.start();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("before-quit", () => api.stop());
