"use client";

import {
  type BrowserSnapshot,
  defaultSpaceAppearance,
  type SpaceAppearance,
  spaceAppearanceSchema,
} from "@morph/contracts";
import { chromeVariables, spaceChrome } from "@morph/design-system";
import { useEffect, useMemo, useState } from "react";
import { updatePreferences, useShell } from "./store";

/**
 * Space appearance (P14E): the chosen palette tints the trusted chrome of the active space only.
 * It never reaches a website, a Morph surface's evidence or any request. Spaces without an
 * explicit choice use a default by position, which is computed, not stored.
 */
export function appearanceOf(
  snapshot: BrowserSnapshot | null,
  spaceId: string | null | undefined,
  chosen: Record<string, SpaceAppearance> | undefined,
): SpaceAppearance {
  const explicit = spaceId ? chosen?.[spaceId] : undefined;
  if (explicit) return explicit;
  const index = snapshot?.spaces.findIndex((s) => s.id === spaceId) ?? 0;
  return defaultSpaceAppearance(Math.max(0, index));
}

/** The appearance being shown for a space: the live preview while editing, else the saved one. */
export function useSpaceAppearance(spaceId: string | null | undefined): SpaceAppearance {
  const snapshot = useShell((s) => s.snapshot);
  const chosen = useShell((s) => s.preferences?.appearance.spaces);
  const preview = useShell((s) => s.appearancePreview);
  if (preview && preview.spaceId === spaceId) return preview.appearance;
  return appearanceOf(snapshot, spaceId, chosen);
}

/** CSS variables and flags for the shell root of the active space. */
export function useChromeStyle(spaceId: string | null | undefined) {
  const appearance = useSpaceAppearance(spaceId);
  const scheme = useShell((s) => s.theme?.resolved ?? "light");
  const contrast = useMedia("(prefers-contrast: more)");
  return useMemo(() => {
    const colors = spaceChrome(appearance, scheme);
    const vars = chromeVariables(colors);
    // Increase Contrast: secondary labels use the primary label colour.
    if (contrast) vars["--shell-label-secondary"] = colors.label;
    return { vars, gradient: appearance.gradient, colors };
  }, [appearance, scheme, contrast]);
}

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/**
 * Saves one space's appearance through main's validated preferences. The stored map is pruned to
 * spaces that still exist, so deleted spaces never accumulate.
 */
export async function saveSpaceAppearance(spaceId: string, appearance: SpaceAppearance | null) {
  const s = useShell.getState();
  const existing = new Set(s.snapshot?.spaces.map((space) => space.id) ?? []);
  const next: Record<string, SpaceAppearance> = {};
  for (const [id, value] of Object.entries(s.preferences?.appearance.spaces ?? {}))
    if (existing.has(id) && id !== spaceId) next[id] = value;
  if (appearance) next[spaceId] = spaceAppearanceSchema.parse(appearance);
  await updatePreferences({ appearance: { spaces: next } });
}
