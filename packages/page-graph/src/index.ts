/**
 * @morph/page-graph: normalization, the Semantic Page Graph, evidence, datasets and incremental
 * reconciliation (SYSTEM.md "Semantic Page Graph algorithm"). Pure TypeScript with no Electron,
 * DOM or Node dependency.
 */
export {
  type BlockCaptureMeta,
  type BuildMetadata,
  type BuildOptions,
  type BuiltPageGraph,
  blockWords,
  buildPageGraph,
  buildPageGraphWithMeta,
  classifyPage,
  countBlocks,
  type PageGraphBody,
  type RecordCaptureMeta,
} from "./build.js";
export { diffGraphs } from "./diff.js";
export { projectEvidence } from "./evidence.js";
export {
  createLedger,
  type DatasetMemory,
  type ReconcileOptions,
  type ReconcileResult,
  type ReconciliationLedger,
  reconcileGraphs,
  reconcileTargetedCapture,
  type ScrollState,
  type TargetedReconcileOptions,
  type TargetedReconcileResult,
  type TargetTokenBinding,
  type TombstoneEntry,
} from "./reconcile.js";
export { sourceReference } from "./reference.js";
export {
  countWords,
  hash64,
  isInstructionLike,
  normalizeText,
  REDACTED,
  redactSecrets,
  slug,
  truncate,
} from "./text.js";
export {
  canonicalIdentity,
  declaredCanonical,
  hasSensitiveParams,
  parseUrl,
  verifyLink,
} from "./url.js";
export { dominantType, parseDate, parseNumber, typeValue } from "./values.js";
