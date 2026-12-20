import { z } from "zod";

/**
 * Browser state and command contracts (BOUNDARIES.md "Browser state" and "Browser command").
 * Electron main is the only authority; the renderer receives snapshots and sends commands.
 */

const id = (prefix: string) =>
  z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9-]{6,64}$`), `Expected a ${prefix} identifier`);

export const tabIdSchema = id("tab");
export const spaceIdSchema = id("space");
export const favoriteIdSchema = id("fav");
export type TabId = z.infer<typeof tabIdSchema>;
export type SpaceId = z.infer<typeof spaceIdSchema>;
export type FavoriteId = z.infer<typeof favoriteIdSchema>;

export const MAX_URL_LENGTH = 8192;
export const MAX_TITLE_LENGTH = 1024;
export const MAX_FAVICON_LENGTH = 96 * 1024;
export const MAX_SPACE_NAME_LENGTH = 40;

export const webUrlSchema = z
  .string()
  .max(MAX_URL_LENGTH)
  .refine((value) => /^https?:\/\//i.test(value), "Expected an http(s) URL");
export const titleSchema = z.string().max(MAX_TITLE_LENGTH);
/** Favicons are normalized by main into small data URLs; the trusted UI never fetches remote images. */
export const faviconSchema = z
  .string()
  .max(MAX_FAVICON_LENGTH)
  .regex(/^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/=]+$/)
  .nullable();
export const spaceNameSchema = z.string().trim().min(1).max(MAX_SPACE_NAME_LENGTH);

/**
 * new: no document (new-tab page). unloaded: restored metadata, no live view yet.
 * loading/ready: live document. failed: main-frame load failed. crashed: renderer process gone.
 */
export const tabLifecycleSchema = z.enum([
  "new",
  "unloaded",
  "loading",
  "ready",
  "failed",
  "crashed",
]);
export type TabLifecycle = z.infer<typeof tabLifecycleSchema>;

export const tabFailureSchema = z.object({
  kind: z.enum(["load-failed", "crashed"]),
  code: z.number().int(),
  description: z.string().max(512),
  url: z.string().max(MAX_URL_LENGTH),
});
export type TabFailure = z.infer<typeof tabFailureSchema>;

export const tabNoticeSchema = z.object({
  kind: z.enum(["blocked-navigation", "blocked-download", "blocked-popup"]),
  message: z.string().max(256),
});
export type TabNotice = z.infer<typeof tabNoticeSchema>;

export const tabSnapshotSchema = z.object({
  viewMode: z.enum(["original", "morph"]).optional(),
  id: tabIdSchema,
  spaceId: spaceIdSchema,
  url: z.string().max(MAX_URL_LENGTH).nullable(),
  title: titleSchema,
  favicon: faviconSchema,
  pinned: z.boolean(),
  lifecycle: tabLifecycleSchema,
  loading: z.boolean(),
  canGoBack: z.boolean(),
  canGoForward: z.boolean(),
  /** New value per committed document. */
  pageInstanceId: z.number().int().nonnegative(),
  /** Increments on each committed document or meaningful same-document route change. */
  navigationEpoch: z.number().int().nonnegative(),
  failure: tabFailureSchema.nullable(),
  notice: tabNoticeSchema.nullable(),
});
export type TabSnapshot = z.infer<typeof tabSnapshotSchema>;

export const spaceSnapshotSchema = z.object({
  id: spaceIdSchema,
  name: spaceNameSchema,
  pinnedTabIds: z.array(tabIdSchema),
  tabIds: z.array(tabIdSchema),
  activeTabId: tabIdSchema.nullable(),
});
export type SpaceSnapshot = z.infer<typeof spaceSnapshotSchema>;

export const favoriteSchema = z.object({
  id: favoriteIdSchema,
  url: webUrlSchema,
  title: titleSchema,
  favicon: faviconSchema,
});
export type Favorite = z.infer<typeof favoriteSchema>;

export const recentSiteSchema = z.object({
  url: webUrlSchema,
  title: titleSchema,
  favicon: faviconSchema,
  visitedAt: z.number().int().nonnegative(),
});
export type RecentSite = z.infer<typeof recentSiteSchema>;

export const browserSnapshotSchema = z.object({
  /** Monotonic per process; the renderer ignores snapshots older than the one it holds. */
  revision: z.number().int().nonnegative(),
  activeSpaceId: spaceIdSchema,
  spaces: z.array(spaceSnapshotSchema).min(1),
  tabs: z.array(tabSnapshotSchema),
  favorites: z.array(favoriteSchema),
  recentSites: z.array(recentSiteSchema),
  closedTabCount: z.number().int().nonnegative(),
});
export type BrowserSnapshot = z.infer<typeof browserSnapshotSchema>;

const navigationInputSchema = z.string().trim().min(1).max(MAX_URL_LENGTH);
const indexSchema = z.number().int().min(0).max(10_000);

/** Discriminated browser commands. Inputs are validated here; main resolves and authorizes them. */
export const browserCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("tab.create"),
    spaceId: spaceIdSchema.optional(),
    input: navigationInputSchema.optional(),
    activate: z.boolean().default(true),
  }),
  z.object({ type: z.literal("tab.select"), tabId: tabIdSchema }),
  z.object({ type: z.literal("tab.close"), tabId: tabIdSchema }),
  z.object({
    type: z.literal("tab.reorder"),
    tabId: tabIdSchema,
    pinned: z.boolean(),
    index: indexSchema,
  }),
  z.object({ type: z.literal("tab.set-pinned"), tabId: tabIdSchema, pinned: z.boolean() }),
  z.object({ type: z.literal("tab.duplicate"), tabId: tabIdSchema }),
  z.object({ type: z.literal("tab.reopen-closed") }),
  z.object({ type: z.literal("tab.move-to-space"), tabId: tabIdSchema, spaceId: spaceIdSchema }),
  z.object({ type: z.literal("tab.navigate"), tabId: tabIdSchema, input: navigationInputSchema }),
  z.object({ type: z.literal("tab.back"), tabId: tabIdSchema }),
  z.object({ type: z.literal("tab.forward"), tabId: tabIdSchema }),
  z.object({ type: z.literal("tab.reload"), tabId: tabIdSchema }),
  z.object({ type: z.literal("tab.stop"), tabId: tabIdSchema }),
  z.object({ type: z.literal("tab.dismiss-notice"), tabId: tabIdSchema }),
  z.object({ type: z.literal("space.create"), name: spaceNameSchema.optional() }),
  z.object({ type: z.literal("space.rename"), spaceId: spaceIdSchema, name: spaceNameSchema }),
  z.object({ type: z.literal("space.select"), spaceId: spaceIdSchema }),
  z.object({ type: z.literal("space.reorder"), spaceId: spaceIdSchema, index: indexSchema }),
  z.object({ type: z.literal("space.delete"), spaceId: spaceIdSchema }),
  z.object({ type: z.literal("favorite.add"), tabId: tabIdSchema }),
  z.object({ type: z.literal("favorite.remove"), favoriteId: favoriteIdSchema }),
  z.object({ type: z.literal("favorite.open"), favoriteId: favoriteIdSchema }),
  z.object({ type: z.literal("recent.clear") }),
]);
export type BrowserCommand = z.input<typeof browserCommandSchema>;
export type ParsedBrowserCommand = z.output<typeof browserCommandSchema>;

export const browserCommandResultSchema = z.object({
  revision: z.number().int().nonnegative(),
  /** Set when the command created a tab or space. */
  createdId: z.union([tabIdSchema, spaceIdSchema]).nullable(),
});
export type BrowserCommandResult = z.infer<typeof browserCommandResultSchema>;

/** Measured website canvas rectangle in window DIPs. Main clamps it to the window. */
export const canvasBoundsSchema = z.object({
  x: z.number().finite().min(0).max(20_000),
  y: z.number().finite().min(0).max(20_000),
  width: z.number().finite().min(0).max(20_000),
  height: z.number().finite().min(0).max(20_000),
});
export type CanvasBounds = z.infer<typeof canvasBoundsSchema>;

/**
 * Trusted shell surfaces that must cover the website canvas. While any is open, main detaches
 * the native view (DESIGN.md section 6) and restores it, without reloading, when all close.
 */
export const shellOverlaySchema = z.enum(["palette", "settings", "dialog", "menu", "workspace"]);

/**
 * A still JPEG of the attached page, shown dimmed beneath shell overlays while the native view
 * is detached. Held in memory only; never persisted.
 */
export const viewBackdropSchema = z
  .string()
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
  .max(16_000_000)
  .nullable();
export type ShellOverlay = z.infer<typeof shellOverlaySchema>;

/** Commands that main's native menus and shortcuts ask the trusted renderer to perform. */
export const uiCommandSchema = z.enum([
  "open-palette",
  "open-palette-new-tab",
  "focus-address",
  "toggle-sidebar",
  "open-settings",
  "rename-space",
  /** P14E: View menu equivalents of toolbar and sidebar controls. */
  "toggle-morph",
  "space-appearance",
  "new-workspace",
  /** Development builds only: the Semantic Page Graph inspector (AD-42). */
  "toggle-graph-inspector",
]);
export type UiCommand = z.infer<typeof uiCommandSchema>;
export const uiCommandEventSchema = z.object({
  command: uiCommandSchema,
  spaceId: spaceIdSchema.optional(),
});
export type UiCommandEvent = z.infer<typeof uiCommandEventSchema>;
