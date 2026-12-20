// Sandboxed preload (CommonJS, no Node modules). Exposes a narrow typed bridge only (AD-10).
// Types are imported as types only and erased; there is no generic invoke() exposed.
import type { IpcChannel, IpcEventChannel, IpcEventPayload, MorphBridge } from "@morph/contracts";
import type { IpcRendererEvent } from "electron";

const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

const invoke = (channel: IpcChannel, payload?: unknown) => ipcRenderer.invoke(channel, payload);
const subscribe = <C extends IpcEventChannel>(
  channel: C,
  listener: (payload: IpcEventPayload<C>) => void,
): (() => void) => {
  // Payloads are schema-validated in main before broadcast (ipc.ts).
  const wrapped = (_event: IpcRendererEvent, payload: IpcEventPayload<C>) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => void ipcRenderer.removeListener(channel, wrapped);
};

const gesture = () =>
  !!(navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;
const noGesture = {
  ok: false as const,
  error: {
    code: "browser.invalid_operation" as const,
    message: "Use a direct browser gesture.",
    source: "desktop" as const,
    retryable: false,
  },
};

const bridge: MorphBridge = {
  generation: {
    command: (request) => {
      if (request.type !== "cancel" && request.type !== "view" && !gesture())
        return Promise.resolve(noGesture);
      return invoke("morph:command", request);
    },
    // Display of a registered image needs no gesture; main checks the generation and registry.
    media: (request) => invoke("morph:media", request),
    onProgress: (listener) => subscribe("morph:progress", listener),
  },
  workspace: {
    // Starting, continuing with fewer sources and opening a source need a direct user gesture.
    command: (request) => {
      if (
        (request.type === "start" || request.type === "open" || request.type === "continue") &&
        !gesture()
      )
        return Promise.resolve(noGesture);
      return invoke("workspace:command", request);
    },
    media: (request) => invoke("workspace:media", request),
    list: () => invoke("workspace:list"),
    onProgress: (listener) => subscribe("workspace:progress", listener),
  },
  app: { getInfo: () => invoke("app:get-info") },
  theme: {
    get: () => invoke("theme:get"),
    set: (preference) => invoke("theme:set", preference),
    onChanged: (listener) => subscribe("theme:changed", listener),
  },
  // The key passes through once, inbound, on a direct gesture. Every result is status only.
  credential: {
    status: () => invoke("credential:status"),
    set: (request) => (gesture() ? invoke("credential:set", request) : Promise.resolve(noGesture)),
    remove: () => (gesture() ? invoke("credential:remove") : Promise.resolve(noGesture)),
  },
  autoMorph: {
    get: () => invoke("automorph:get"),
    command: (request) =>
      request.type === "disable" || request.type === "remove" || gesture()
        ? invoke("automorph:command", request)
        : Promise.resolve(noGesture),
    onChanged: (listener) => subscribe("automorph:changed", listener),
  },
  api: {
    getState: () => invoke("api:get-state"),
    onStateChanged: (listener) => subscribe("api:state-changed", listener),
  },
  browser: {
    getState: () => invoke("browser:get-state"),
    execute: (command) => invoke("browser:execute", command),
    onStateChanged: (listener) => subscribe("browser:state-changed", listener),
  },
  view: {
    setBounds: (bounds) => invoke("view:set-bounds", bounds),
    setOverlays: (overlays) => invoke("view:set-overlays", overlays),
    captureBackdrop: () => invoke("view:capture-backdrop"),
  },
  menu: {
    showTab: (request) => invoke("menu:tab", request),
    showSpace: (request) => invoke("menu:space", request),
    showFavorite: (request) => invoke("menu:favorite", request),
  },
  preferences: {
    get: () => invoke("preferences:get"),
    set: (patch) => invoke("preferences:set", patch),
    onChanged: (listener) => subscribe("preferences:changed", listener),
  },
  ui: {
    onCommand: (listener) => subscribe("ui:command", listener),
  },
  analysis: {
    start: (request) => invoke("analysis:start", request),
    cancel: (request) => invoke("analysis:cancel", request),
    onProgress: (listener) => subscribe("analysis:progress", listener),
  },
  context: {
    status: () => invoke("context:status"),
    inspect: (request) => invoke("context:inspect", request),
    onChanged: (listener) => subscribe("context:changed", listener),
  },
  capture: {
    page: (request) => invoke("capture:page", request),
    cancel: (request) => invoke("capture:cancel", request),
    observe: (request) => invoke("capture:observe", request),
    loadMore: (request) => invoke("capture:load-more", request),
    onUpdated: (listener) => subscribe("capture:updated", listener),
  },
};

contextBridge.exposeInMainWorld("morph", Object.freeze(bridge));
