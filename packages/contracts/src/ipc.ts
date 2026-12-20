import { z } from "zod";
import { analysisEventSchema, analysisRequestSchema } from "./analysis.js";
import { apiConnectionStateSchema } from "./api.js";
import { autoMorphCommandSchema, autoMorphPreferencesSchema } from "./automorph.js";
import {
  browserCommandResultSchema,
  browserCommandSchema,
  browserSnapshotSchema,
  canvasBoundsSchema,
  favoriteIdSchema,
  shellOverlaySchema,
  spaceIdSchema,
  tabIdSchema,
  uiCommandEventSchema,
  viewBackdropSchema,
} from "./browser.js";
import { contextRequestSchema, databaseStatusSchema, inspectionSchema } from "./context.js";
import { credentialStatusSchema, gatewayKeyInputSchema } from "./credentials.js";
import { resultSchema } from "./errors.js";
import { morphCommandSchema, morphEventSchema } from "./generation.js";
import { mediaRequestSchema, mediaResultSchema, workspaceMediaRequestSchema } from "./media.js";
import {
  captureCancelRequestSchema,
  captureCancelResultSchema,
  captureOutcomeSchema,
  captureRequestSchema,
  captureUpdateEventSchema,
  loadMoreOutcomeSchema,
  loadMoreRequestSchema,
  observationStateSchema,
  observeRequestSchema,
} from "./page-graph.js";
import {
  browserPreferencesPatchSchema,
  browserPreferencesSchema,
  themePreferenceSchema,
  themeStateSchema,
} from "./preferences.js";
import { maxWorkspaces, workspaceCommandSchema, workspaceEventSchema } from "./workspace.js";

/** App information exposed to the trusted renderer. */
export const appInfoSchema = z.object({
  name: z.literal("MORPH"),
  version: z.string(),
  platform: z.enum(["darwin", "win32", "linux"]),
  packaged: z.boolean(),
  versions: z.object({ electron: z.string(), chromium: z.string(), node: z.string() }),
});
export type AppInfo = z.infer<typeof appInfoSchema>;

/**
 * Narrow, typed IPC surface (AD-10). Each channel declares its request and response
 * schemas. Main validates sender and request; preload exposes one function per channel.
 */
export const ipcContract = {
  "morph:command": { request: morphCommandSchema, response: resultSchema(z.null()) },
  // One registered image of the requesting generation's pinned snapshot (P14D). Never a URL.
  "morph:media": { request: mediaRequestSchema, response: resultSchema(mediaResultSchema) },
  "workspace:command": { request: workspaceCommandSchema, response: resultSchema(z.null()) },
  "workspace:media": {
    request: workspaceMediaRequestSchema,
    response: resultSchema(mediaResultSchema),
  },
  "workspace:list": {
    request: z.undefined(),
    response: resultSchema(z.array(workspaceEventSchema).max(maxWorkspaces)),
  },
  "analysis:start": { request: analysisRequestSchema, response: resultSchema(analysisEventSchema) },
  "analysis:cancel": {
    request: z.strictObject({ generationId: z.uuid() }),
    response: resultSchema(z.boolean()),
  },
  "context:status": {
    request: z.undefined(),
    response: resultSchema(
      databaseStatusSchema.extend({ failedTabs: z.array(tabIdSchema).max(8) }),
    ),
  },
  "context:inspect": { request: contextRequestSchema, response: resultSchema(inspectionSchema) },
  "app:get-info": { request: z.undefined(), response: resultSchema(appInfoSchema) },
  "theme:get": { request: z.undefined(), response: resultSchema(themeStateSchema) },
  "theme:set": { request: themePreferenceSchema, response: resultSchema(themeStateSchema) },
  "api:get-state": { request: z.undefined(), response: resultSchema(apiConnectionStateSchema) },
  /** Credential status only. The key crosses this boundary once, inbound, in credential:set. */
  "credential:status": { request: z.undefined(), response: resultSchema(credentialStatusSchema) },
  "credential:set": {
    request: gatewayKeyInputSchema,
    response: resultSchema(credentialStatusSchema),
  },
  "credential:remove": {
    request: z.undefined(),
    response: resultSchema(credentialStatusSchema),
  },
  "automorph:get": { request: z.undefined(), response: resultSchema(autoMorphPreferencesSchema) },
  "automorph:command": {
    request: autoMorphCommandSchema,
    response: resultSchema(autoMorphPreferencesSchema),
  },
  "browser:get-state": { request: z.undefined(), response: resultSchema(browserSnapshotSchema) },
  "browser:execute": {
    request: browserCommandSchema,
    response: resultSchema(browserCommandResultSchema),
  },
  "view:set-bounds": { request: canvasBoundsSchema, response: resultSchema(z.null()) },
  "view:set-overlays": {
    request: z.array(shellOverlaySchema).max(8),
    response: resultSchema(z.null()),
  },
  "view:capture-backdrop": { request: z.undefined(), response: resultSchema(viewBackdropSchema) },
  "menu:tab": { request: z.object({ tabId: tabIdSchema }), response: resultSchema(z.null()) },
  "menu:space": {
    request: z.object({ spaceId: spaceIdSchema }),
    response: resultSchema(z.null()),
  },
  "menu:favorite": {
    request: z.object({ favoriteId: favoriteIdSchema }),
    response: resultSchema(z.null()),
  },
  "preferences:get": { request: z.undefined(), response: resultSchema(browserPreferencesSchema) },
  "preferences:set": {
    request: browserPreferencesPatchSchema,
    response: resultSchema(browserPreferencesSchema),
  },
  /** Captures a tab's page into a Semantic Page Graph (AD-42). Development builds only for now. */
  "capture:page": { request: captureRequestSchema, response: resultSchema(captureOutcomeSchema) },
  "capture:cancel": {
    request: captureCancelRequestSchema,
    response: resultSchema(captureCancelResultSchema),
  },
  /** Authorizes or stops isolated-world mutation observation (Phase 6). Development-only until F04. */
  "capture:observe": {
    request: observeRequestSchema,
    response: resultSchema(observationStateSchema),
  },
  /** User-initiated bounded infinite-scroll loading (Phase 6). Development-only until F04. */
  "capture:load-more": {
    request: loadMoreRequestSchema,
    response: resultSchema(loadMoreOutcomeSchema),
  },
} as const;

export type IpcChannel = keyof typeof ipcContract;
/** What a caller sends (defaults may be omitted). */
export type IpcRequest<C extends IpcChannel> = z.input<(typeof ipcContract)[C]["request"]>;
/** What a handler receives after validation (defaults applied). */
export type IpcParsedRequest<C extends IpcChannel> = z.output<(typeof ipcContract)[C]["request"]>;
export type IpcResponse<C extends IpcChannel> = z.infer<(typeof ipcContract)[C]["response"]>;

/** Main to renderer push events. */
export const ipcEventContract = {
  "morph:progress": morphEventSchema,
  "workspace:progress": workspaceEventSchema,
  "theme:changed": themeStateSchema,
  "api:state-changed": apiConnectionStateSchema,
  "browser:state-changed": browserSnapshotSchema,
  "preferences:changed": browserPreferencesSchema,
  "automorph:changed": autoMorphPreferencesSchema,
  "ui:command": uiCommandEventSchema,
  "capture:updated": captureUpdateEventSchema,
  "context:changed": tabIdSchema,
  "analysis:progress": analysisEventSchema,
} as const;
export type IpcEventChannel = keyof typeof ipcEventContract;
export type IpcEventPayload<C extends IpcEventChannel> = z.infer<(typeof ipcEventContract)[C]>;

/** Shape of the API the preload exposes as `window.morph`. */
export interface MorphBridge {
  generation: {
    command(request: IpcRequest<"morph:command">): Promise<IpcResponse<"morph:command">>;
    media(request: IpcRequest<"morph:media">): Promise<IpcResponse<"morph:media">>;
    onProgress(listener: (event: IpcEventPayload<"morph:progress">) => void): () => void;
  };
  workspace: {
    command(request: IpcRequest<"workspace:command">): Promise<IpcResponse<"workspace:command">>;
    media(request: IpcRequest<"workspace:media">): Promise<IpcResponse<"workspace:media">>;
    list(): Promise<IpcResponse<"workspace:list">>;
    onProgress(listener: (event: IpcEventPayload<"workspace:progress">) => void): () => void;
  };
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
  credential: {
    status(): Promise<IpcResponse<"credential:status">>;
    set(request: IpcRequest<"credential:set">): Promise<IpcResponse<"credential:set">>;
    remove(): Promise<IpcResponse<"credential:remove">>;
  };
  autoMorph: {
    get(): Promise<IpcResponse<"automorph:get">>;
    command(request: IpcRequest<"automorph:command">): Promise<IpcResponse<"automorph:command">>;
    onChanged(listener: (prefs: IpcEventPayload<"automorph:changed">) => void): () => void;
  };
  browser: {
    getState(): Promise<IpcResponse<"browser:get-state">>;
    execute(command: IpcRequest<"browser:execute">): Promise<IpcResponse<"browser:execute">>;
    onStateChanged(
      listener: (snapshot: IpcEventPayload<"browser:state-changed">) => void,
    ): () => void;
  };
  view: {
    setBounds(bounds: IpcRequest<"view:set-bounds">): Promise<IpcResponse<"view:set-bounds">>;
    setOverlays(
      overlays: IpcRequest<"view:set-overlays">,
    ): Promise<IpcResponse<"view:set-overlays">>;
    captureBackdrop(): Promise<IpcResponse<"view:capture-backdrop">>;
  };
  menu: {
    showTab(request: IpcRequest<"menu:tab">): Promise<IpcResponse<"menu:tab">>;
    showSpace(request: IpcRequest<"menu:space">): Promise<IpcResponse<"menu:space">>;
    showFavorite(request: IpcRequest<"menu:favorite">): Promise<IpcResponse<"menu:favorite">>;
  };
  preferences: {
    get(): Promise<IpcResponse<"preferences:get">>;
    set(patch: IpcRequest<"preferences:set">): Promise<IpcResponse<"preferences:set">>;
    onChanged(listener: (prefs: IpcEventPayload<"preferences:changed">) => void): () => void;
  };
  ui: {
    onCommand(listener: (event: IpcEventPayload<"ui:command">) => void): () => void;
  };
  analysis: {
    start(request: IpcRequest<"analysis:start">): Promise<IpcResponse<"analysis:start">>;
    cancel(request: IpcRequest<"analysis:cancel">): Promise<IpcResponse<"analysis:cancel">>;
    onProgress(listener: (event: IpcEventPayload<"analysis:progress">) => void): () => void;
  };
  context: {
    status(): Promise<IpcResponse<"context:status">>;
    inspect(request: IpcRequest<"context:inspect">): Promise<IpcResponse<"context:inspect">>;
    onChanged(listener: (tabId: string) => void): () => void;
  };
  capture: {
    page(request: IpcRequest<"capture:page">): Promise<IpcResponse<"capture:page">>;
    cancel(request: IpcRequest<"capture:cancel">): Promise<IpcResponse<"capture:cancel">>;
    observe(request: IpcRequest<"capture:observe">): Promise<IpcResponse<"capture:observe">>;
    loadMore(request: IpcRequest<"capture:load-more">): Promise<IpcResponse<"capture:load-more">>;
    onUpdated(listener: (event: IpcEventPayload<"capture:updated">) => void): () => void;
  };
}
