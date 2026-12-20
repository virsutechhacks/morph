"use client";

import {
  type MediaResult,
  type TabSnapshot,
  type WorkspaceCommand,
  type WorkspaceEvent,
  workspaceEventSchema,
} from "@morph/contracts";
import { create } from "zustand";
import { getBridge } from "./bridge";
import { useShell } from "./store";

export type WorkspaceView = { kind: "compose" } | { kind: "workspace"; workspaceId: string } | null;
const terminal = new Set(["failed", "cancelled", "stale"]);

/**
 * Mirror of main's session workspaces (AD-46). Main owns sources, pins and generation; the
 * renderer orders validated events and keeps only which view is shown. Nothing is persisted.
 */
interface WorkspaceState {
  items: Record<string, WorkspaceEvent>;
  order: string[];
  view: WorkspaceView;
  receive(raw: unknown): void;
  hydrate(list: readonly WorkspaceEvent[]): void;
  remove(workspaceId: string): void;
  show(view: WorkspaceView): void;
}
export const useWorkspaces = create<WorkspaceState>()((set, get) => ({
  items: {},
  order: [],
  view: null,
  receive(raw) {
    const parsed = workspaceEventSchema.safeParse(raw);
    if (!parsed.success) return;
    const next = parsed.data;
    const { items, order } = get();
    const old = items[next.workspaceId];
    let merged: WorkspaceEvent;
    if (
      next.sequence === 1 &&
      next.state === "capturing" &&
      next.generationId !== old?.generationId
    )
      merged = next;
    else {
      if (
        !old ||
        old.generationId !== next.generationId ||
        next.sequence !== old.sequence + 1 ||
        terminal.has(old.state)
      )
        return;
      if (next.pack && old.pack && next.pack.requestId !== old.pack.requestId) return;
      merged = next.state === "failed" || next.state === "cancelled" ? next : { ...old, ...next };
    }
    set({
      items: { ...items, [next.workspaceId]: merged },
      order: order.includes(next.workspaceId) ? order : [...order, next.workspaceId],
    });
  },
  hydrate(list) {
    const items: Record<string, WorkspaceEvent> = {};
    for (const raw of list) {
      const parsed = workspaceEventSchema.safeParse(raw);
      if (parsed.success) items[parsed.data.workspaceId] = parsed.data;
    }
    set({ items, order: Object.keys(items) });
  },
  remove(workspaceId) {
    const { items, order, view } = get();
    const { [workspaceId]: _, ...rest } = items;
    set({
      items: rest,
      order: order.filter((id) => id !== workspaceId),
      view: view?.kind === "workspace" && view.workspaceId === workspaceId ? null : view,
    });
  },
  show: (view) => set({ view }),
}));

export async function workspaceCommand(request: WorkspaceCommand) {
  try {
    const result = await getBridge()?.workspace.command(request);
    if (result?.ok) return true;
    useShell.getState().showMessage(result?.error.message ?? "Desktop unavailable.");
  } catch {
    useShell.getState().showMessage("The desktop connection was interrupted.");
  }
  return false;
}

/** Resolves one registered image of a workspace generation through main (P14H). Never a URL. */
export async function workspaceMedia(
  workspaceId: string,
  generationId: string,
  asset: string,
): Promise<MediaResult> {
  try {
    const result = await getBridge()?.workspace.media({ workspaceId, generationId, asset });
    if (result?.ok) return result.value;
  } catch {
    // Reported below as an unavailable image with its source still reachable.
  }
  return { status: "unavailable", asset, reason: "network" };
}

/** Why a tab cannot be offered as a source, or null. Main checks again before reading it. */
export function sourceIneligibility(tab: TabSnapshot): string | null {
  if (tab.lifecycle === "new" || !tab.url || tab.pageInstanceId < 1) return "Empty tab";
  if (!tab.url.startsWith("https:")) return "Only public HTTPS pages";
  if (tab.lifecycle === "unloaded") return "Not loaded. Open the tab first";
  if (tab.lifecycle !== "ready") return "Still loading";
  return null;
}

export const sourceRef = (tab: TabSnapshot) => ({
  tabId: tab.id,
  pageInstanceId: tab.pageInstanceId,
  navigationEpoch: tab.navigationEpoch,
});

export function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
