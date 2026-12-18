/**
 * @morph/capture-engine: secure webpage capture, isolated-world DOM observation and bounded
 * incremental loading (SYSTEM.md, AD-42, Phase 6). Fixed scripts run in a tab's isolated world;
 * eligibility policies, staleness checks, reconciliation and strict budgets decide every update.
 */
export {
  documentEligibility,
  type EligibilityOptions,
  mergeReasons,
  type NetworkFacts,
  networkEligibility,
  urlEligibility,
} from "./eligibility.js";
export { type ExtractorOptions, extractPage } from "./extractor.js";
export { type AddressClass, classifyAddress, isAddressLiteral } from "./ip.js";
export {
  disconnectPageObserver,
  installPageObserver,
  type ObserverDisconnectOptions,
  type ObserverInstallOptions,
  type ObserverWaitOptions,
  waitPageObserverBatch,
} from "./observer.js";
export {
  CAPTURE_WORLD_ID,
  captureScript,
  EXTRACTOR_BUDGET_MS,
  observerDisconnectScript,
  observerInstallScript,
  observerWaitScript,
  scrollStepScript,
  targetedCaptureScript,
} from "./script.js";
export { performScrollStep, type ScrollStepOptions } from "./scroller.js";
export {
  type CapturePorts,
  CaptureService,
  type CaptureServiceOptions,
  type CaptureTarget,
  type LiveDocument,
} from "./service.js";
