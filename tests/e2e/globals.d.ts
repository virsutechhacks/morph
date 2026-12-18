import type { MorphBridge } from "@morph/contracts";

declare global {
  interface Window {
    /** The trusted shell's preload bridge (AD-10); absent in website views. */
    morph?: MorphBridge;
  }
}
