import { captureLimits } from "@morph/contracts";
import { extractPage } from "./extractor.js";

/**
 * The isolated world capture scripts run in. It shares the page's DOM but not its JavaScript
 * globals or prototypes, so a page cannot observe or tamper with the extractor. World 0 is the
 * page's main world and 999 is Electron's own preload world.
 */
export const CAPTURE_WORLD_ID = 1001;

/** In-page time budget: what remains of the 500 ms covers transfer, validation and the graph. */
export const EXTRACTOR_BUDGET_MS = 300;

let script: string | null = null;

/**
 * The fixed, application-owned capture script: the extractor's own source applied to constant
 * options. Nothing from the page, the user or the network is interpolated into it.
 */
export function captureScript(): string {
  script ??= `(${extractPage.toString()})(${JSON.stringify({
    timeBudgetMs: EXTRACTOR_BUDGET_MS,
    limits: captureLimits,
  })})`;
  return script;
}
