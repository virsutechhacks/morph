/**
 * @morph/browser-core: tab, space and navigation domain logic (SYSTEM.md). No Electron, no React.
 * Electron main owns the single authoritative instance; the renderer only mirrors snapshots.
 */
export * from "./model.js";
export * from "./navigation-input.js";
export type * from "./ports.js";
export * from "./session.js";
