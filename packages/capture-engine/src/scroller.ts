import type { RawScrollStepResult } from "@morph/contracts";

export interface ScrollStepOptions {
  /** Maximum time to wait for lazy DOM updates after scrolling, bounded within the 10s op budget. */
  settleTimeoutMs: number;
  /** Quiet window after mutations stop before returning early. */
  settleQuietMs: number;
}

/**
 * Performs one bounded, user-authorized scroll step inside the isolated world (Phase 6).
 *
 * Supports both document scrolling and detectable nested scroll containers, distinguishes
 * virtualized viewport stepping from non-virtualized bottom-trigger scrolling, detects explicit
 * end-of-content indicators vs temporary loading/no-growth, and NEVER clicks arbitrary page
 * controls, submits forms, or executes page-supplied code.
 */
export async function performScrollStep(options: ScrollStepOptions): Promise<string> {
  const doc = document;
  const started = performance.now();
  const END_TEXT =
    /^(?:no more (?:items|results|posts|records|stories|entries|content|data|matches)|end of (?:results|feed|list|content|items)|you(?:'ve| have) reached the end|that's all(?: for now)?|all \d+ (?:items|results|records|entries) (?:loaded|shown)|showing all \d+|nothing more to load)\.?$/i;
  const BUSY_TEXT = /^loading(?:\.{0,3}| more\.*)?$/i;
  const EXCLUDED_SCROLL_TAGS = new Set(["pre", "code", "textarea", "select", "nav"]);

  const isVisible = (el: Element): boolean => {
    if (!el.isConnected) return false;
    try {
      return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    } catch {
      return true;
    }
  };

  const parsePosInt = (value: string | null): number | null => {
    if (!value) return null;
    const n = Number.parseInt(value.trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  // Collect roots (document + open shadow roots, bounded) to detect nested scroll containers.
  const roots: (Document | ShadowRoot)[] = [doc];
  for (let r = 0; r < roots.length && roots.length < 256; r++) {
    const root = roots[r];
    if (!root) continue;
    const els = root.querySelectorAll("*");
    for (let i = 0; i < els.length && roots.length < 256; i++) {
      const el = els[i];
      if (el?.shadowRoot) roots.push(el.shadowRoot);
    }
  }

  // Score detectable nested scroll containers.
  let bestNested: { el: Element; score: number } | null = null;
  let scanned = 0;
  for (const root of roots) {
    const els = root.querySelectorAll("*");
    for (let i = 0; i < els.length && scanned < 4000; i++) {
      const el = els[i];
      if (!el) continue;
      scanned += 1;
      if (el === doc.documentElement || el === doc.body) continue;
      if (EXCLUDED_SCROLL_TAGS.has(el.localName)) continue;
      if ((el as HTMLElement).isContentEditable === true) continue;
      if (el.clientHeight < 120 || el.clientWidth < 160) continue;
      if (el.scrollHeight <= el.clientHeight + 24) continue;
      if (!isVisible(el)) continue;
      const cs = getComputedStyle(el);
      if (!/^(?:auto|scroll|overlay)$/.test(cs.overflowY)) continue;

      let score = Math.min(40, (el.clientHeight * el.clientWidth) / 10_000);
      const role = (el.getAttribute("role") ?? "").toLowerCase();
      if (
        role === "feed" ||
        role === "list" ||
        role === "grid" ||
        role === "table" ||
        el.closest('main, [role="main"]')
      ) {
        score += 50;
      }
      // Bonus for containers holding repeated records/items.
      const kids = el.children;
      let repeating = kids.length >= 3;
      if (!repeating && kids.length === 1 && kids[0] && kids[0].children.length >= 3) {
        repeating = true;
      }
      if (repeating || el.querySelector('[role="listitem"], [role="row"], [role="article"]')) {
        score += 40;
      }
      const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (remaining > 8) score += 30;
      if (!bestNested || score > bestNested.score) bestNested = { el, score };
    }
  }

  const docEl = doc.scrollingElement ?? doc.documentElement;
  const docScrollable = docEl.scrollHeight > (docEl.clientHeight || window.innerHeight) + 24;

  let target: RawScrollStepResult["target"] = "none";
  let container: Element = docEl;
  if (
    bestNested &&
    (!docScrollable ||
      (bestNested.score >= 70 &&
        (bestNested.el.scrollHeight - bestNested.el.scrollTop - bestNested.el.clientHeight > 8 ||
          bestNested.el.scrollHeight >= docEl.scrollHeight * 0.4)))
  ) {
    target = "nested-container";
    container = bestNested.el;
  } else if (docScrollable) {
    target = "document";
    container = docEl;
  }

  const isVirtualizedContainer = (el: Element): boolean => {
    const scope = target === "document" ? (doc.body ?? el) : el;
    const setSize =
      parsePosInt(scope.getAttribute("aria-setsize")) ??
      parsePosInt(scope.querySelector("[aria-setsize]")?.getAttribute("aria-setsize") ?? null);
    const rowCount =
      parsePosInt(scope.getAttribute("aria-rowcount")) ??
      parsePosInt(scope.querySelector("[aria-rowcount]")?.getAttribute("aria-rowcount") ?? null);
    const items = scope.querySelectorAll(
      '[aria-posinset], [aria-rowindex], [data-index], [data-item-id], [data-record-id], [role="listitem"], [role="row"], article, .card, .item, .row',
    );
    if (setSize !== null && items.length > 0 && setSize > items.length) return true;
    if (rowCount !== null && items.length > 0 && rowCount > items.length) return true;
    let positioned = 0;
    for (let i = 0; i < Math.min(items.length, 20); i++) {
      const item = items[i];
      if (!item) continue;
      const cs = getComputedStyle(item);
      if (cs.position === "absolute" || (cs.transform && cs.transform !== "none")) {
        positioned += 1;
      }
    }
    if (positioned >= 2) return true;
    if (target === "nested-container") {
      const inner = el.firstElementChild;
      if (inner) {
        const ics = getComputedStyle(inner);
        const pt = Number.parseFloat(ics.paddingTop) || 0;
        const pb = Number.parseFloat(ics.paddingBottom) || 0;
        if (pt >= 120 || pb >= 120) return true;
      }
      // Check tall empty spacer divs inside nested container.
      for (const kid of el.querySelectorAll("div")) {
        if (kid.childElementCount === 0 && !(kid.textContent ?? "").trim()) {
          if (kid.getBoundingClientRect().height >= 120) return true;
        }
      }
    }
    return false;
  };

  const detectEndOfContent = (
    scope: Element,
    atBottomNow: boolean,
  ): { detected: boolean; signal: string | null } => {
    const checkHost = target === "document" ? (doc.body ?? scope) : scope;
    const hosts: Element[] = [checkHost];
    if (target === "nested-container" && checkHost.nextElementSibling) {
      hosts.push(checkHost.nextElementSibling);
    }
    for (const host of hosts) {
      if (
        host.getAttribute("data-end-of-content") === "true" ||
        host.getAttribute("data-has-more") === "false" ||
        host.getAttribute("data-exhausted") === "true" ||
        host.getAttribute("data-complete") === "true"
      ) {
        return { detected: true, signal: "data-end-of-content" };
      }
      const attrSentinel = host.querySelector(
        '[data-end-of-content="true"], [data-has-more="false"], [data-exhausted="true"], [data-complete="true"]',
      );
      if (attrSentinel && isVisible(attrSentinel)) {
        const txt = (attrSentinel.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
        return { detected: true, signal: txt || "data-end-of-content" };
      }
    }
    if (atBottomNow) {
      const setSizeEl = checkHost.matches("[aria-setsize]")
        ? checkHost
        : checkHost.querySelector("[aria-setsize]");
      const setSize = parsePosInt(setSizeEl?.getAttribute("aria-setsize") ?? null);
      if (setSize !== null) {
        let maxPos = 0;
        for (const el of checkHost.querySelectorAll("[aria-posinset]")) {
          const pos = parsePosInt(el.getAttribute("aria-posinset"));
          if (pos !== null && pos > maxPos) maxPos = pos;
        }
        if (maxPos >= setSize) {
          return { detected: true, signal: `aria-setsize ${maxPos}/${setSize}` };
        }
      }
    }
    // Visible short end-of-feed status elements inside or immediately after the scroll container.
    for (const host of hosts) {
      const candidates = host.querySelectorAll(
        '[role="status"], [aria-live], footer, p, div, span, li',
      );
      const tailStart = Math.max(0, candidates.length - 40);
      for (let i = tailStart; i < candidates.length; i++) {
        const el = candidates[i];
        if (!el || el.childElementCount > 1 || !isVisible(el)) continue;
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text.length >= 6 && text.length <= 80 && END_TEXT.test(text)) {
          return { detected: true, signal: text };
        }
      }
    }
    return { detected: false, signal: null };
  };

  const detectBusy = (scope: Element): boolean => {
    const checkHost = target === "document" ? (doc.body ?? scope) : scope;
    if (checkHost.getAttribute("aria-busy") === "true") return true;
    const busyEl = checkHost.querySelector(
      '[aria-busy="true"], [role="progressbar"], [data-loading="true"]',
    );
    if (busyEl && isVisible(busyEl)) return true;
    const statuses = checkHost.querySelectorAll('[role="status"], [aria-live], .loading, .spinner');
    for (const el of statuses) {
      if (!isVisible(el)) continue;
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      if (text.length <= 32 && BUSY_TEXT.test(text)) return true;
    }
    return false;
  };

  const virtualized = target !== "none" && isVirtualizedContainer(container);
  const clientHeight =
    target === "document"
      ? Math.max(1, Math.round(docEl.clientHeight || window.innerHeight))
      : Math.max(1, Math.round(container.clientHeight));
  const beforeScrollTop = Math.max(0, Math.round(container.scrollTop));
  const beforeScrollHeight = Math.max(0, Math.round(container.scrollHeight));
  const maxScrollTop = Math.max(0, beforeScrollHeight - clientHeight);

  let moved = false;
  let domMutated = false;
  const watchRoot = target === "nested-container" ? container : (doc.body ?? doc.documentElement);

  const settle = async (): Promise<void> => {
    const maxTimeout = Math.max(120, options.settleTimeoutMs);
    const quietMs = Math.max(80, Math.min(options.settleQuietMs, maxTimeout));
    // Allow enough time for real network-backed feeds to append DOM nodes after scrolling, while
    // cutting off quickly when the scroll position did not move (already at the bottom).
    const idleCutMs = Math.min(maxTimeout, moved ? 1300 : 400);
    await new Promise<void>((resolve) => {
      let done = false;
      let quietTimer: ReturnType<typeof setTimeout> | null = null;
      let maxTimer: ReturnType<typeof setTimeout> | null = null;
      let idleTimer: ReturnType<typeof setTimeout> | null = null;
      let mo: MutationObserver | null = null;

      const finish = () => {
        if (done) return;
        done = true;
        if (quietTimer !== null) clearTimeout(quietTimer);
        if (maxTimer !== null) clearTimeout(maxTimer);
        if (idleTimer !== null) clearTimeout(idleTimer);
        mo?.disconnect();
        resolve();
      };

      const bumpQuiet = () => {
        domMutated = true;
        if (idleTimer !== null) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
        if (quietTimer !== null) clearTimeout(quietTimer);
        quietTimer = setTimeout(() => {
          if (!detectBusy(container)) finish();
        }, quietMs);
      };

      if (watchRoot) {
        mo = new MutationObserver((records) => {
          for (const r of records) {
            if (r.type === "childList" && (r.addedNodes.length > 0 || r.removedNodes.length > 0)) {
              bumpQuiet();
              return;
            }
            if (r.type === "characterData") {
              bumpQuiet();
              return;
            }
          }
        });
        mo.observe(watchRoot, { childList: true, subtree: true, characterData: true });
      }

      maxTimer = setTimeout(finish, maxTimeout);
      idleTimer = setTimeout(() => {
        if (container.scrollHeight > beforeScrollHeight + 8) {
          bumpQuiet();
          return;
        }
        if (!detectBusy(container)) finish();
      }, idleCutMs);
    });
  };

  if (target !== "none") {
    const step = Math.max(200, Math.round(clientHeight * 0.85));
    const desiredTop = virtualized ? Math.min(maxScrollTop, beforeScrollTop + step) : maxScrollTop;
    if (Math.abs(desiredTop - beforeScrollTop) >= 2) {
      if (target === "document") {
        // When a page has a footer below `<main>`, pause briefly at the bottom of `<main>` so
        // IntersectionObserver sentinels positioned at the end of the feed intersect before
        // advancing to the document bottom.
        const mainEl = !virtualized ? doc.querySelector('main, [role="main"]') : null;
        if (mainEl) {
          const mainBottom = Math.round(mainEl.getBoundingClientRect().bottom + beforeScrollTop);
          const sentinelTop = Math.max(0, Math.min(maxScrollTop, mainBottom - clientHeight + 80));
          if (sentinelTop > beforeScrollTop + 40 && sentinelTop < desiredTop - 80) {
            window.scrollTo({ top: sentinelTop, behavior: "instant" });
            await new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            );
          }
        }
        window.scrollTo({ top: desiredTop, behavior: "instant" });
      } else {
        container.scrollTop = desiredTop;
      }
      moved = Math.abs(Math.round(container.scrollTop) - beforeScrollTop) >= 2;
    }
    await settle();
  }

  const afterScrollTop = Math.max(0, Math.round(container.scrollTop));
  const afterScrollHeight = Math.max(0, Math.round(container.scrollHeight));
  const atBottom = afterScrollTop + clientHeight >= afterScrollHeight - 8;
  const end = detectEndOfContent(container, atBottom);
  const busy = detectBusy(container);
  const domGrew = afterScrollHeight > beforeScrollHeight + 8 || domMutated;

  const result: RawScrollStepResult = {
    target,
    virtualized,
    moved,
    beforeScrollTop,
    afterScrollTop,
    beforeScrollHeight,
    afterScrollHeight,
    clientHeight,
    atBottom,
    endOfContent: end.detected,
    endOfContentSignal: end.signal,
    busy,
    domGrew,
    settleMs: Math.max(0, Math.round(performance.now() - started)),
  };
  return JSON.stringify(result);
}
