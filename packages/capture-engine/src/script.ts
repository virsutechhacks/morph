import { captureLimits, loadMoreLimits, observationLimits } from "@morph/contracts";
import { extractPage } from "./extractor.js";
import { disconnectPageObserver, installPageObserver, waitPageObserverBatch } from "./observer.js";
import { performScrollStep } from "./scroller.js";

/**
 * The isolated world capture scripts run in. It shares the page's DOM but not its JavaScript
 * globals or prototypes, so a page cannot observe or tamper with the extractor. World 0 is the
 * page's main world and 999 is Electron's own preload world.
 */
export const CAPTURE_WORLD_ID = 1001;

/** In-page time budget: what remains of the 500 ms covers transfer, validation and the graph. */
export const EXTRACTOR_BUDGET_MS = 300;

const TARGET_TOKEN = /^tgt_\d{1,12}$/;
const OBSERVER_TOKEN = /^obs_[0-9a-f]{8,32}$/;

let fullScript: string | null = null;

/**
 * The fixed, application-owned capture script: the extractor's own source applied to constant
 * options. Nothing from the page, the user or the network is interpolated into it.
 */
export function captureScript(): string {
  fullScript ??= `(${extractPage.toString()})(${JSON.stringify({
    timeBudgetMs: EXTRACTOR_BUDGET_MS,
    limits: captureLimits,
  })})`;
  return fullScript;
}

/**
 * Fixed targeted recapture script over MORPH's own isolated-world container tokens (Phase 6).
 * Tokens are strictly validated against `/^tgt_\d{1,12}$/` and bounded to `maxTargetedRoots`.
 */
export function targetedCaptureScript(targetTokens: string[]): string {
  const safeTokens = targetTokens
    .filter((token) => TARGET_TOKEN.test(token))
    .slice(0, observationLimits.maxTargetedRoots);
  return `(${extractPage.toString()})(${JSON.stringify({
    timeBudgetMs: EXTRACTOR_BUDGET_MS,
    limits: captureLimits,
    mode: "targeted",
    targetTokens: safeTokens,
  })})`;
}

/** Fixed isolated-world MutationObserver install script (Phase 6). */
export function observerInstallScript(
  token: string,
  overrides: Partial<{ debounceMs: number; maxWaitMs: number }> = {},
): string {
  if (!OBSERVER_TOKEN.test(token)) throw new Error("Invalid observer token");
  const debounceMs = Math.max(
    20,
    Math.min(overrides.debounceMs ?? observationLimits.debounceMs, 2000),
  );
  const maxWaitMs = Math.max(
    debounceMs,
    Math.min(overrides.maxWaitMs ?? observationLimits.maxWaitMs, 5000),
  );
  return `(${installPageObserver.toString()})(${JSON.stringify({
    token,
    debounceMs,
    maxWaitMs,
    maxDirtyRoots: observationLimits.maxDirtyRoots,
    maxTargetedRoots: observationLimits.maxTargetedRoots,
    maxObservedShadowRoots: observationLimits.maxObservedShadowRoots,
    maxPendingMutations: observationLimits.maxPendingMutations,
  })})`;
}

/** Fixed isolated-world script that awaits the next coalesced mutation batch. */
export function observerWaitScript(token: string): string {
  if (!OBSERVER_TOKEN.test(token)) throw new Error("Invalid observer token");
  return `(${waitPageObserverBatch.toString()})(${JSON.stringify({ token })})`;
}

/** Fixed isolated-world script that disconnects the installed observer and clears timers. */
export function observerDisconnectScript(token: string | null): string {
  if (token !== null && !OBSERVER_TOKEN.test(token)) throw new Error("Invalid observer token");
  return `(${disconnectPageObserver.toString()})(${JSON.stringify({ token })})`;
}

/** Fixed isolated-world script for one bounded scroll step (Phase 6). */
export function scrollStepScript(
  overrides: Partial<{ settleTimeoutMs: number; settleQuietMs: number }> = {},
): string {
  const settleTimeoutMs = Math.max(
    120,
    Math.min(
      overrides.settleTimeoutMs ?? loadMoreLimits.settleTimeoutMs,
      loadMoreLimits.maxOperationMs,
    ),
  );
  const settleQuietMs = Math.max(
    50,
    Math.min(overrides.settleQuietMs ?? loadMoreLimits.settleQuietMs, settleTimeoutMs),
  );
  return `(${performScrollStep.toString()})(${JSON.stringify({
    settleTimeoutMs,
    settleQuietMs,
  })})`;
}
