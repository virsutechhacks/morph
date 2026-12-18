/**
 * @morph/page-graph: normalization, the Semantic Page Graph, evidence and datasets (SYSTEM.md
 * "Semantic Page Graph algorithm"). Pure TypeScript with no Electron, DOM or Node dependency.
 */
export {
  type BuildOptions,
  blockWords,
  buildPageGraph,
  classifyPage,
  type PageGraphBody,
} from "./build.js";
export { diffGraphs } from "./diff.js";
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
