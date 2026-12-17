import {
  faviconSchema,
  favoriteSchema,
  recentSiteSchema,
  spaceIdSchema,
  spaceNameSchema,
  tabIdSchema,
  titleSchema,
  webUrlSchema,
} from "@morph/contracts";
import { z } from "zod";
import type { BrowserModel } from "./model.js";

/**
 * Browser-session metadata persisted between launches (AD-34). Organization and navigation
 * metadata only: URLs, titles, small favicons. Never page content, form data or credentials.
 */
export const persistedSessionSchema = z
  .object({
    version: z.literal(1),
    activeSpaceId: spaceIdSchema,
    spaces: z
      .array(
        z.object({
          id: spaceIdSchema,
          name: spaceNameSchema,
          activeTabId: tabIdSchema.nullable(),
          tabs: z
            .array(
              z.object({
                id: tabIdSchema,
                url: webUrlSchema.nullable(),
                title: titleSchema,
                favicon: faviconSchema,
                pinned: z.boolean(),
              }),
            )
            .max(500),
        }),
      )
      .min(1)
      .max(50),
    favorites: z.array(favoriteSchema).max(100),
    recentSites: z.array(recentSiteSchema).max(50),
  })
  .superRefine((session, ctx) => {
    const spaceIds = new Set(session.spaces.map((s) => s.id));
    const tabIds = session.spaces.flatMap((s) => s.tabs.map((t) => t.id));
    if (spaceIds.size !== session.spaces.length)
      ctx.addIssue({ code: "custom", message: "Duplicate space" });
    if (new Set(tabIds).size !== tabIds.length)
      ctx.addIssue({ code: "custom", message: "Duplicate tab" });
  });
export type PersistedSession = z.infer<typeof persistedSessionSchema>;

export type RestoreMode = "all" | "organization";

export function serializeSession(model: BrowserModel): PersistedSession {
  const snapshot = model.snapshot();
  const tabs = new Map(snapshot.tabs.map((t) => [t.id, t]));
  return {
    version: 1,
    activeSpaceId: snapshot.activeSpaceId,
    spaces: snapshot.spaces.map((space) => ({
      id: space.id,
      name: space.name,
      activeTabId: space.activeTabId,
      tabs: [...space.pinnedTabIds, ...space.tabIds].flatMap((id) => {
        const tab = tabs.get(id);
        if (!tab) return [];
        const url = tab.url && /^https?:\/\//i.test(tab.url) ? tab.url : null;
        return [{ id, url, title: tab.title, favicon: tab.favicon, pinned: tab.pinned }];
      }),
    })),
    favorites: snapshot.favorites,
    recentSites: snapshot.recentSites,
  };
}

/** Applies the startup preference: "organization" keeps spaces, favorites and pinned tabs only. */
export function selectRestorable(session: PersistedSession, mode: RestoreMode): PersistedSession {
  if (mode === "all") return session;
  return {
    ...session,
    spaces: session.spaces.map((space) => {
      const tabs = space.tabs.filter((t) => t.pinned);
      return {
        ...space,
        tabs,
        activeTabId: tabs.some((t) => t.id === space.activeTabId) ? space.activeTabId : null,
      };
    }),
  };
}
