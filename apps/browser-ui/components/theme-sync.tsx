"use client";

import { applyResolvedTheme } from "@morph/design-system";
import { useEffect } from "react";
import { getBridge } from "../lib/bridge";

/** Mirrors main-owned theme state onto the document. Without the bridge, CSS follows the OS. */
export function ThemeSync() {
  useEffect(() => {
    const bridge = getBridge();
    if (!bridge) return;
    let active = true;
    void bridge.theme.get().then((result) => {
      if (active && result.ok) applyResolvedTheme(result.value.resolved);
    });
    const unsubscribe = bridge.theme.onChanged((state) => applyResolvedTheme(state.resolved));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return null;
}
