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
