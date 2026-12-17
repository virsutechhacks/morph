// Sandboxed preload (CommonJS, no Node modules). Exposes a narrow typed bridge only (AD-10).
// Types are imported as types only and erased; there is no generic invoke() exposed.
import type { IpcChannel, IpcEventChannel, MorphBridge } from "@morph/contracts";

const { contextBridge, ipcRenderer } = require("electron") as typeof import("electron");

const invoke = (channel: IpcChannel, payload?: unknown) => ipcRenderer.invoke(channel, payload);
const subscribe = (channel: IpcEventChannel, listener: (payload: never) => void): (() => void) => {
  const wrapped = (_event: unknown, payload: never) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => void ipcRenderer.removeListener(channel, wrapped);
};

const bridge: MorphBridge = {
  app: { getInfo: () => invoke("app:get-info") },
  theme: {
    get: () => invoke("theme:get"),
    set: (preference) => invoke("theme:set", preference),
    onChanged: (listener) => subscribe("theme:changed", listener),
  },
  api: {
    getState: () => invoke("api:get-state"),
    onStateChanged: (listener) => subscribe("api:state-changed", listener),
  },
};

contextBridge.exposeInMainWorld("morph", Object.freeze(bridge));
