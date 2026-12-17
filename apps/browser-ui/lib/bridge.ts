import type { MorphBridge } from "@morph/contracts";

declare global {
  interface Window {
    /** Exposed by the Electron preload (AD-10). Absent when opened outside the desktop shell. */
    morph?: MorphBridge;
  }
}

/** Returns the desktop bridge, or null when running outside Electron (disconnected state). */
export function getBridge(): MorphBridge | null {
  return typeof window !== "undefined" && window.morph ? window.morph : null;
}
