/**
 * @morph/capture-engine: secure webpage capture (SYSTEM.md, AD-42). A fixed extractor runs in a
 * tab's isolated world; eligibility policies, staleness checks and the capture budget decide
 * whether its result becomes a validated Semantic Page Graph.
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
export { CAPTURE_WORLD_ID, captureScript, EXTRACTOR_BUDGET_MS } from "./script.js";
export {
  type CapturePorts,
  CaptureService,
  type CaptureServiceOptions,
  type CaptureTarget,
  type LiveDocument,
} from "./service.js";
