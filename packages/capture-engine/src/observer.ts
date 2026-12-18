import type { RawMutationBatch } from "@morph/contracts";

export interface ObserverInstallOptions {
  token: string;
  debounceMs: number;
  maxWaitMs: number;
  maxDirtyRoots: number;
  maxTargetedRoots: number;
  maxObservedShadowRoots: number;
  maxPendingMutations: number;
}

export interface ObserverWaitOptions {
  token: string;
}

export interface ObserverDisconnectOptions {
  token: string | null;
}

/**
 * Installs MORPH's fixed, application-owned isolated-world MutationObserver (Phase 6).
 *
 * Must remain 100% self-contained (serialized via Function.prototype.toString).
 * Observes document + open shadow roots + lazy image loads, filters decorative animations and
 * unrelated styling mutations, coalesces mutation bursts with debounce + maxWait, and never
 * mutates the DOM, never reads form values/cookies/storage, and never queues unbounded batches.
 */
export function installPageObserver(options: ObserverInstallOptions): string {
  interface TargetEntry {
    token: string;
    kind: string;
    region: string;
  }
  interface ActiveObserver {
    token: string;
    disconnect: () => void;
    waitNext: () => Promise<string>;
    observedShadowRoots: () => number;
  }
  interface IsolatedRegistry {
    elementToToken: WeakMap<Element, TargetEntry>;
    tokenToRef: Map<string, { ref: WeakRef<Element>; kind: string; region: string }>;
    nextTokenId: number;
    observer: ActiveObserver | null;
  }

  const STATE_KEY = "__morphIsolatedCaptureState__";
  const hostGlobal = globalThis as unknown as Record<string, IsolatedRegistry | undefined>;
  const isolated: IsolatedRegistry = hostGlobal[STATE_KEY] ?? {
    elementToToken: new WeakMap(),
    tokenToRef: new Map(),
    nextTokenId: 1,
    observer: null,
  };
  hostGlobal[STATE_KEY] = isolated;

  // Stop any previous observer in this isolated world before installing the new one.
  if (isolated.observer) {
    try {
      isolated.observer.disconnect();
    } catch {
      // Ignore cleanup errors from prior observers.
    }
    isolated.observer = null;
  }

  const doc = document;
  const SKIP_TAGS = new Set([
    "script",
    "style",
    "link",
    "meta",
    "noscript",
    "template",
    "head",
    "title",
    "base",
    "br",
    "hr",
    "wbr",
  ]);
  const CONTROL_TAGS = new Set([
    "input",
    "textarea",
    "select",
    "option",
    "optgroup",
    "datalist",
    "button",
    "progress",
    "meter",
    "output",
  ]);
  const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
  const LANDMARK_TAGS = new Set(["main", "nav", "header", "footer", "aside", "dialog"]);
  const LANDMARK_ROLES = new Set([
    "main",
    "navigation",
    "search",
    "complementary",
    "banner",
    "contentinfo",
    "dialog",
    "alertdialog",
  ]);
  const MEANINGFUL_ATTRS = new Set([
    "href",
    "src",
    "srcset",
    "alt",
    "title",
    "datetime",
    "cite",
    "hidden",
    "aria-hidden",
    "aria-expanded",
    "aria-label",
    "aria-posinset",
    "aria-setsize",
    "aria-rowindex",
    "aria-rowcount",
    "aria-live",
    "open",
    "role",
    "itemprop",
    "itemid",
    "loading",
  ]);
  const VISIBILITY_CLASS =
    /\b(?:hidden|hide|show|shown|visible|invisible|open|opened|closed|collapse|collapsed|expand|expanded|sr-only|d-none|is-hidden|is-visible|is-open|loaded|lazy)\b/i;

  const isVisible = (el: Element): boolean => {
    if (!el.isConnected) return false;
    try {
      return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    } catch {
      return true;
    }
  };

  const extractVisibilityStyle = (styleAttr: string | null): string => {
    if (!styleAttr) return "";
    const parts: string[] = [];
    for (const decl of styleAttr.split(";")) {
      const idx = decl.indexOf(":");
      if (idx <= 0) continue;
      const prop = decl.slice(0, idx).trim().toLowerCase();
      const val = decl
        .slice(idx + 1)
        .trim()
        .toLowerCase();
      if (prop === "display" || prop === "visibility" || prop === "clip" || prop === "clip-path") {
        parts.push(`${prop}:${val}`);
      } else if (prop === "opacity") {
        // Distinguish zero opacity (hidden) vs visible (> 0); ignore decorative fade frames.
        const n = Number.parseFloat(val);
        parts.push(`opacity:${Number.isFinite(n) && n === 0 ? "0" : "1"}`);
      }
    }
    return parts.sort().join(";");
  };

  const isEligibilitySignalNode = (node: Node): boolean => {
    if (node.nodeType !== 1) return false;
    const el = node as Element;
    const tag = el.localName;
    if (tag === "meta" && (el.getAttribute("name") ?? "").toLowerCase() === "robots") return true;
    if (tag === "input") {
      const type = (el.getAttribute("type") ?? "").toLowerCase();
      const auto = (el.getAttribute("autocomplete") ?? "").toLowerCase();
      if (type === "password" || auto.includes("cc-") || auto.includes("one-time-code"))
        return true;
    }
    if (el.querySelector) {
      if (
        el.querySelector(
          'input[type="password" i], input[autocomplete*="cc-number" i], input[autocomplete~="one-time-code" i], meta[name="robots" i]',
        )
      ) {
        return true;
      }
    }
    return false;
  };

  const isIgnoredSubtree = (node: Node | null): boolean => {
    let cur: Node | null = node;
    while (cur) {
      if (cur.nodeType === 1) {
        const el = cur as Element;
        if (SKIP_TAGS.has(el.localName) || CONTROL_TAGS.has(el.localName)) return true;
        if ((el as HTMLElement).isContentEditable === true) return true;
      }
      cur = cur.parentNode ?? (cur instanceof ShadowRoot ? cur.host : null);
    }
    return false;
  };

  const isHeadingOrLandmark = (el: Element): boolean => {
    const tag = el.localName;
    if (HEADING_TAGS.has(tag) || LANDMARK_TAGS.has(tag)) return true;
    const r = (el.getAttribute("role") ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
    return r === "heading" || LANDMARK_ROLES.has(r);
  };

  const findTargetToken = (node: Node | null): { token: string; kind: string } | null => {
    let cur: Node | null = node;
    while (cur) {
      if (cur.nodeType === 1) {
        const el = cur as Element;
        const entry = isolated.elementToToken.get(el);
        if (entry) return { token: entry.token, kind: entry.kind };
        if (HEADING_TAGS.has(el.localName)) return null;
      }
      cur = cur.parentNode ?? (cur instanceof ShadowRoot ? cur.host : null);
    }
    return null;
  };

  let disconnected = false;
  let seq = 0;
  let rawMutations = 0;
  let meaningfulMutations = 0;
  let ignoredMutations = 0;
  let categories = { added: 0, removed: 0, text: 0, attributes: 0, shadow: 0, lazy: 0 };
  const dirtyTokens = new Set<string>();
  let fallbackReason: string | null = null;
  let firstMutationAt = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let maxWaitTimer: ReturnType<typeof setTimeout> | null = null;

  // Bounded single-slot pending batch (never accumulates an unbounded queue).
  let readyBatch: Extract<RawMutationBatch, { kind: "batch" }> | null = null;
  let waiter: ((json: string) => void) | null = null;

  const visibilityCache = new WeakMap<Element, boolean>();
  const observers: MutationObserver[] = [];
  const observedRoots = new Set<Node>();
  let shadowRootCount = 0;

  const clearTimers = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (maxWaitTimer !== null) {
      clearTimeout(maxWaitTimer);
      maxWaitTimer = null;
    }
  };

  const deliver = (payload: RawMutationBatch) => {
    if (waiter) {
      const resolve = waiter;
      waiter = null;
      resolve(JSON.stringify(payload));
      return;
    }
    if (payload.kind !== "batch") return;
    if (!readyBatch) {
      readyBatch = payload;
      return;
    }
    // Coalesce into the single pending slot while main is busy capturing.
    const mergedTokens = [...new Set([...readyBatch.targetTokens, ...payload.targetTokens])];
    const mergedFallback =
      readyBatch.fallbackReason ??
      payload.fallbackReason ??
      (mergedTokens.length > options.maxTargetedRoots ? "too-many-targets" : null);
    readyBatch = {
      kind: "batch",
      token: options.token,
      seq: payload.seq,
      rawMutations: readyBatch.rawMutations + payload.rawMutations,
      meaningfulMutations: readyBatch.meaningfulMutations + payload.meaningfulMutations,
      ignoredMutations: readyBatch.ignoredMutations + payload.ignoredMutations,
      categories: {
        added: readyBatch.categories.added + payload.categories.added,
        removed: readyBatch.categories.removed + payload.categories.removed,
        text: readyBatch.categories.text + payload.categories.text,
        attributes: readyBatch.categories.attributes + payload.categories.attributes,
        shadow: readyBatch.categories.shadow + payload.categories.shadow,
        lazy: readyBatch.categories.lazy + payload.categories.lazy,
      },
      targetTokens: mergedTokens.slice(0, options.maxTargetedRoots),
      targetedEligible:
        mergedFallback === null &&
        mergedTokens.length > 0 &&
        mergedTokens.length <= options.maxTargetedRoots,
      fallbackReason: mergedFallback,
      coalescedMs: readyBatch.coalescedMs + payload.coalescedMs,
      observedShadowRoots: shadowRootCount,
    };
  };

  const flush = () => {
    clearTimers();
    if (disconnected || meaningfulMutations === 0) return;
    seq += 1;
    const tokens = [...dirtyTokens];
    if (tokens.length > options.maxTargetedRoots) {
      fallbackReason ??= "too-many-targets";
    }
    const batch: Extract<RawMutationBatch, { kind: "batch" }> = {
      kind: "batch",
      token: options.token,
      seq,
      rawMutations,
      meaningfulMutations,
      ignoredMutations,
      categories: { ...categories },
      targetTokens: tokens.slice(0, options.maxTargetedRoots),
      targetedEligible:
        fallbackReason === null && tokens.length > 0 && tokens.length <= options.maxTargetedRoots,
      fallbackReason,
      coalescedMs: Math.max(0, Math.round(performance.now() - firstMutationAt)),
      observedShadowRoots: shadowRootCount,
    };
    rawMutations = 0;
    meaningfulMutations = 0;
    ignoredMutations = 0;
    categories = { added: 0, removed: 0, text: 0, attributes: 0, shadow: 0, lazy: 0 };
    dirtyTokens.clear();
    fallbackReason = null;
    firstMutationAt = 0;
    deliver(batch);
  };

  const scheduleFlush = () => {
    if (disconnected) return;
    if (firstMutationAt === 0) firstMutationAt = performance.now();
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(flush, options.debounceMs);
    if (maxWaitTimer === null) {
      maxWaitTimer = setTimeout(flush, options.maxWaitMs);
    }
  };

  const markTarget = (node: Node | null, forceFallback: string | null) => {
    if (forceFallback) {
      fallbackReason ??= forceFallback;
      return;
    }
    const found = findTargetToken(node);
    if (!found) {
      fallbackReason ??= "untracked-container";
      return;
    }
    if (dirtyTokens.size < options.maxDirtyRoots) {
      dirtyTokens.add(found.token);
    } else {
      fallbackReason ??= "too-many-targets";
    }
  };

  const observeShadowRoot = (shadow: ShadowRoot) => {
    if (disconnected || observedRoots.has(shadow)) return;
    if (shadowRootCount >= options.maxObservedShadowRoots) return;
    observedRoots.add(shadow);
    shadowRootCount += 1;
    const mo = new MutationObserver((records) => handleRecords(records, true));
    mo.observe(shadow, {
      childList: true,
      subtree: true,
      characterData: true,
      characterDataOldValue: true,
      attributes: true,
      attributeOldValue: true,
    });
    observers.push(mo);
    scanOpenShadows(shadow);
  };

  const scanOpenShadows = (root: Document | ShadowRoot | Element) => {
    if (shadowRootCount >= options.maxObservedShadowRoots) return;
    if (root instanceof Element && root.shadowRoot) observeShadowRoot(root.shadowRoot);
    if (!("querySelectorAll" in root)) return;
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length && shadowRootCount < options.maxObservedShadowRoots; i++) {
      const el = all[i];
      if (el?.shadowRoot) observeShadowRoot(el.shadowRoot);
    }
  };

  const nodeHasMeaning = (node: Node): boolean => {
    if (node.nodeType === 3) return (node.nodeValue ?? "").trim().length > 0;
    if (node.nodeType !== 1) return false;
    const el = node as Element;
    if (SKIP_TAGS.has(el.localName) || CONTROL_TAGS.has(el.localName)) return false;
    if (el.localName === "img" || el.shadowRoot) return true;
    if ((el.textContent ?? "").trim().length > 0) return true;
    return el.querySelector("img") !== null;
  };

  const handleRecords = (records: MutationRecord[], fromShadow: boolean) => {
    if (disconnected) return;
    let sawMeaningful = false;
    const limit = Math.min(records.length, options.maxPendingMutations);
    for (let i = 0; i < limit; i++) {
      const rec = records[i];
      if (!rec) continue;
      rawMutations += 1;

      if (rec.type === "childList") {
        let addedMeaningful = false;
        let removedMeaningful = false;
        let structureFallback: string | null = null;

        for (let a = 0; a < rec.addedNodes.length; a++) {
          const node = rec.addedNodes[a];
          if (!node) continue;
          if (isEligibilitySignalNode(node)) {
            addedMeaningful = true;
            structureFallback = "eligibility-signal";
          }
          if (node.nodeType === 1) {
            const el = node as Element;
            scanOpenShadows(el);
            if (isHeadingOrLandmark(el)) structureFallback ??= "structure-changed";
          }
          if (nodeHasMeaning(node)) addedMeaningful = true;
        }
        for (let r = 0; r < rec.removedNodes.length; r++) {
          const node = rec.removedNodes[r];
          if (!node) continue;
          if (node.nodeType === 1 && isHeadingOrLandmark(node as Element)) {
            structureFallback ??= "structure-changed";
          }
          if (nodeHasMeaning(node)) removedMeaningful = true;
        }
        if (
          !structureFallback &&
          isIgnoredSubtree(rec.target) &&
          !addedMeaningful &&
          !removedMeaningful
        ) {
          ignoredMutations += 1;
          continue;
        }
        if (!addedMeaningful && !removedMeaningful) {
          ignoredMutations += 1;
          continue;
        }
        meaningfulMutations += 1;
        if (addedMeaningful) categories.added += 1;
        if (removedMeaningful) categories.removed += 1;
        if (fromShadow) categories.shadow += 1;
        markTarget(rec.target, structureFallback);
        sawMeaningful = true;
        continue;
      }

      if (rec.type === "characterData") {
        if (isIgnoredSubtree(rec.target)) {
          ignoredMutations += 1;
          continue;
        }
        const parent = rec.target.parentElement;
        if (parent && !isVisible(parent)) {
          ignoredMutations += 1;
          continue;
        }
        const before = (rec.oldValue ?? "").trim();
        const after = (rec.target.nodeValue ?? "").trim();
        if (before === after) {
          ignoredMutations += 1;
          continue;
        }
        meaningfulMutations += 1;
        categories.text += 1;
        if (fromShadow) categories.shadow += 1;
        const headingChange = parent && isHeadingOrLandmark(parent) ? "heading-changed" : null;
        markTarget(rec.target, headingChange);
        sawMeaningful = true;
        continue;
      }

      if (rec.type === "attributes") {
        const el = rec.target as Element;
        const attr = (rec.attributeName ?? "").toLowerCase();
        if (el.localName === "meta" && (el.getAttribute("name") ?? "").toLowerCase() === "robots") {
          meaningfulMutations += 1;
          categories.attributes += 1;
          markTarget(el, "eligibility-signal");
          sawMeaningful = true;
          continue;
        }
        if (isIgnoredSubtree(el)) {
          ignoredMutations += 1;
          continue;
        }
        const newVal = el.getAttribute(attr);
        if (newVal === rec.oldValue) {
          ignoredMutations += 1;
          continue;
        }
        if (attr === "style") {
          const oldVisStyle = extractVisibilityStyle(rec.oldValue);
          const newVisStyle = extractVisibilityStyle(newVal);
          const nowVis = isVisible(el);
          const prevVis = visibilityCache.get(el);
          visibilityCache.set(el, nowVis);
          const flipped =
            (prevVis !== undefined && prevVis !== nowVis) ||
            (oldVisStyle !== newVisStyle && nodeHasMeaning(el));
          if (!flipped) {
            ignoredMutations += 1;
            continue;
          }
          meaningfulMutations += 1;
          categories.attributes += 1;
          if (fromShadow) categories.shadow += 1;
          markTarget(el, "visibility-changed");
          sawMeaningful = true;
          continue;
        }
        if (attr === "class") {
          const nowVis = isVisible(el);
          const prevVis = visibilityCache.get(el);
          visibilityCache.set(el, nowVis);
          const flipped =
            prevVis !== undefined
              ? prevVis !== nowVis && nodeHasMeaning(el)
              : VISIBILITY_CLASS.test(rec.oldValue ?? "") !== VISIBILITY_CLASS.test(newVal ?? "") &&
                nodeHasMeaning(el);
          if (!flipped) {
            ignoredMutations += 1;
            continue;
          }
          meaningfulMutations += 1;
          categories.attributes += 1;
          if (fromShadow) categories.shadow += 1;
          markTarget(el, "visibility-changed");
          sawMeaningful = true;
          continue;
        }
        if (
          MEANINGFUL_ATTRS.has(attr) ||
          /^data-(?:[\w-]*-)?(?:id|key|index|src|state|loaded)$/i.test(attr)
        ) {
          meaningfulMutations += 1;
          if (attr === "src" || attr === "srcset" || attr === "data-src") categories.lazy += 1;
          else categories.attributes += 1;
          if (fromShadow) categories.shadow += 1;
          const attrFallback =
            attr === "hidden" || attr === "aria-hidden" || attr === "open" || attr === "role"
              ? "visibility-changed"
              : null;
          markTarget(el, attrFallback);
          sawMeaningful = true;
          continue;
        }
        ignoredMutations += 1;
      }
    }
    if (sawMeaningful) scheduleFlush();
  };

  // Observe documentElement (including head meta[name=robots] and body mutations).
  const rootObserver = new MutationObserver((records) => handleRecords(records, false));
  if (doc.documentElement) {
    observedRoots.add(doc.documentElement);
    rootObserver.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      characterDataOldValue: true,
      attributes: true,
      attributeOldValue: true,
    });
    observers.push(rootObserver);
    scanOpenShadows(doc);
  }

  // Catch lazy-loaded images completing decode without DOM attribute mutation.
  const onImageLoad = (event: Event) => {
    if (disconnected) return;
    const target = event.target;
    if (!(target instanceof HTMLImageElement)) return;
    if (target.naturalWidth < 48 || target.naturalHeight < 48 || !isVisible(target)) return;
    rawMutations += 1;
    meaningfulMutations += 1;
    categories.lazy += 1;
    markTarget(target, null);
    scheduleFlush();
  };
  doc.addEventListener("load", onImageLoad, true);

  const disconnect = () => {
    if (disconnected) return;
    disconnected = true;
    clearTimers();
    for (const mo of observers) {
      try {
        mo.disconnect();
      } catch {
        // Ignore disconnect errors on detached nodes.
      }
    }
    observers.length = 0;
    observedRoots.clear();
    dirtyTokens.clear();
    doc.removeEventListener("load", onImageLoad, true);
    readyBatch = null;
    if (waiter) {
      const resolve = waiter;
      waiter = null;
      resolve(JSON.stringify({ kind: "stopped", token: options.token }));
    }
    if (isolated.observer?.token === options.token) {
      isolated.observer = null;
    }
  };

  const waitNext = (): Promise<string> => {
    if (disconnected)
      return Promise.resolve(JSON.stringify({ kind: "stopped", token: options.token }));
    if (readyBatch) {
      const batch = readyBatch;
      readyBatch = null;
      return Promise.resolve(JSON.stringify(batch));
    }
    return new Promise<string>((resolve) => {
      waiter = resolve;
    });
  };

  isolated.observer = {
    token: options.token,
    disconnect,
    waitNext,
    observedShadowRoots: () => shadowRootCount,
  };

  return JSON.stringify({ ok: true, token: options.token, observedShadowRoots: shadowRootCount });
}

/** Awaits the next coalesced mutation batch from the installed isolated-world observer. */
export function waitPageObserverBatch(options: ObserverWaitOptions): Promise<string> {
  interface ActiveObserver {
    token: string;
    waitNext: () => Promise<string>;
  }
  interface IsolatedRegistry {
    observer: ActiveObserver | null;
  }
  const STATE_KEY = "__morphIsolatedCaptureState__";
  const hostGlobal = globalThis as unknown as Record<string, IsolatedRegistry | undefined>;
  const obs = hostGlobal[STATE_KEY]?.observer;
  if (!obs || obs.token !== options.token) {
    return Promise.resolve(JSON.stringify({ kind: "stopped", token: options.token }));
  }
  return obs.waitNext();
}

/** Disconnects and cleans up the installed isolated-world observer and all timers. */
export function disconnectPageObserver(options: ObserverDisconnectOptions): string {
  interface ActiveObserver {
    token: string;
    disconnect: () => void;
  }
  interface IsolatedRegistry {
    observer: ActiveObserver | null;
  }
  const STATE_KEY = "__morphIsolatedCaptureState__";
  const hostGlobal = globalThis as unknown as Record<string, IsolatedRegistry | undefined>;
  const obs = hostGlobal[STATE_KEY]?.observer;
  if (!obs || (options.token !== null && obs.token !== options.token)) {
    return JSON.stringify({ disconnected: false });
  }
  obs.disconnect();
  return JSON.stringify({ disconnected: true });
}
