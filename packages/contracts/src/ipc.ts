import { z } from "zod";
import { apiConnectionStateSchema } from "./api.js";
import { resultSchema } from "./errors.js";
import { themePreferenceSchema, themeStateSchema } from "./preferences.js";

/** App information exposed to the trusted renderer. */
export const appInfoSchema = z.object({
  name: z.literal("MORPH"),
  version: z.string(),
  platform: z.enum(["darwin", "win32", "linux"]),
  packaged: z.boolean(),
});
export type AppInfo = z.infer<typeof appInfoSchema>;

/**
 * Narrow, typed IPC surface (AD-10). Each channel declares its request and response
 * schemas. Main validates sender and request; preload exposes one function per channel.
 */
export const ipcContract = {
  "app:get-info": { request: z.undefined(), response: resultSchema(appInfoSchema) },
  "theme:get": { request: z.undefined(), response: resultSchema(themeStateSchema) },
  "theme:set": { request: themePreferenceSchema, response: resultSchema(themeStateSchema) },
  "api:get-state": { request: z.undefined(), response: resultSchema(apiConnectionStateSchema) },
} as const;

export type IpcChannel = keyof typeof ipcContract;
export type IpcRequest<C extends IpcChannel> = z.infer<(typeof ipcContract)[C]["request"]>;
export type IpcResponse<C extends IpcChannel> = z.infer<(typeof ipcContract)[C]["response"]>;

/** Main to renderer push events. */
export const ipcEventContract = {
  "theme:changed": themeStateSchema,
  "api:state-changed": apiConnectionStateSchema,
} as const;
export type IpcEventChannel = keyof typeof ipcEventContract;
export type IpcEventPayload<C extends IpcEventChannel> = z.infer<(typeof ipcEventContract)[C]>;

/** Shape of the API the preload exposes as `window.morph`. */
export interface MorphBridge {
  app: { getInfo(): Promise<IpcResponse<"app:get-info">> };
  theme: {
    get(): Promise<IpcResponse<"theme:get">>;
    set(preference: IpcRequest<"theme:set">): Promise<IpcResponse<"theme:set">>;
    onChanged(listener: (state: IpcEventPayload<"theme:changed">) => void): () => void;
  };
  api: {
    getState(): Promise<IpcResponse<"api:get-state">>;
    onStateChanged(listener: (state: IpcEventPayload<"api:state-changed">) => void): () => void;
  };
}
