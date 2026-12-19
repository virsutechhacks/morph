import { urlEligibility } from "@morph/capture-engine";
import {
  type ApiConnectionState,
  type AutoMorphCommand,
  type AutoMorphPreferences,
  autoMorphPreferencesSchema,
  type BrowserSnapshot,
  MorphError,
  type MorphEvent,
  maxAutoMorphSites,
} from "@morph/contracts";
import type { BrowserController } from "./browser/controller.js";
import type { MorphCoordinator } from "./morph.js";

/** Bounds for automatic requests (AD-47). Manual Morph is unaffected. */
export const autoMorphLimits = {
  /** The page must stay loaded and selected this long before anything starts. */
  settleMs: 1500,
  /** Automatic generations per app session. */
  perSession: 3,
  /** Minimum time between two automatic starts on the same origin. */
  perOriginMs: 60_000,
} as const;

export interface AutoMorphPorts {
  load: () => AutoMorphPreferences;
  save: (next: AutoMorphPreferences) => void;
  browser: Pick<BrowserController, "capturePage" | "activeTabId" | "setMorph">;
  morph: Pick<MorphCoordinator, "automatic">;
  api: () => ApiConnectionState;
  now: () => number;
  timer: (run: () => void, ms: number) => () => void;
}

function deny(message: string): never {
  throw new MorphError({
    code: "browser.invalid_operation",
    source: "desktop",
    retryable: false,
    message,
  });
}
const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};
const documentOf = (tab: {
  tabId?: string;
  id?: string;
  pageInstanceId: number;
  navigationEpoch: number;
}) => `${tab.tabId ?? tab.id}:${tab.pageInstanceId}:${tab.navigationEpoch}`;

/**
 * Opt-in Auto Morph (ADR-002, AD-47). Off by default. It considers only the active tab, after
 * its document finished loading and stayed selected, on an origin the user allowed with an
 * objective. Each document is tried at most once, so page mutations never trigger it again. A
 * valid session result is shown without a request. Automatic generations are capped per session
 * and per origin, and a failed automatic request pauses Auto Morph until the user turns it on.
 */
export class AutoMorph {
  private preferences: AutoMorphPreferences;
  private readonly attempted = new Set<string>();
  private readonly lastStart = new Map<string, number>();
  private started = 0;
  private paused = false;
  private pending: { document: string; cancel: () => void } | null = null;
  private readonly listeners = new Set<(prefs: AutoMorphPreferences) => void>();

  constructor(private readonly ports: AutoMorphPorts) {
    this.preferences = ports.load();
  }

  get current(): AutoMorphPreferences {
    return this.preferences;
  }
  /** Session-only state the renderer may show. */
  get status() {
    return { started: this.started, paused: this.paused };
  }
  onChanged(listener: (prefs: AutoMorphPreferences) => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private set(next: AutoMorphPreferences) {
    const valid = autoMorphPreferencesSchema.parse(next);
    this.ports.save(valid);
    this.preferences = valid;
    for (const listener of this.listeners) listener(valid);
    if (!valid.enabled) this.clear();
    return valid;
  }

  command(cmd: AutoMorphCommand): AutoMorphPreferences {
    const { sites } = this.preferences;
    switch (cmd.type) {
      case "enable":
        this.paused = false;
        return this.set({ ...this.preferences, enabled: true });
      case "disable":
        return this.set({ ...this.preferences, enabled: false });
      case "remove":
        return this.set({
          ...this.preferences,
          sites: sites.filter((s) => s.origin !== cmd.origin),
        });
      case "allow": {
        if (!this.preferences.enabled) deny("Turn on Auto Morph in Settings first.");
        // The origin comes from the live document, never from the renderer.
        const page = this.ports.browser.capturePage(cmd.tabId);
        if (
          !page?.contents ||
          page.pageInstanceId !== cmd.pageInstanceId ||
          page.navigationEpoch !== cmd.navigationEpoch
        )
          deny("The tab changed. Try again.");
        const origin = originOf(page.url);
        if (!origin || urlEligibility(page.url, { allowLoopback: false }).length)
          deny("Only eligible public HTTPS sites can use Auto Morph.");
        const others = sites.filter((s) => s.origin !== origin);
        if (others.length >= maxAutoMorphSites)
          deny("Remove a site first. Auto Morph keeps up to 50.");
        // This document already has the user's attention; only later visits run automatically.
        this.attempted.add(documentOf(page));
        return this.set({
          ...this.preferences,
          sites: [...others, { origin, objective: cmd.objective }],
        });
      }
    }
  }

  private clear() {
    this.pending?.cancel();
    this.pending = null;
  }

  /** The objective for a page, when every condition for an automatic request holds. */
  private candidate(snapshot: Pick<BrowserSnapshot, "tabs">) {
    if (!this.preferences.enabled || this.paused || this.started >= autoMorphLimits.perSession)
      return null;
    const active = this.ports.browser.activeTabId;
    const tab = snapshot.tabs.find((t) => t.id === active);
    if (!tab?.url || tab.lifecycle !== "ready" || tab.viewMode === "morph") return null;
    if (this.attempted.has(documentOf(tab))) return null;
    if (urlEligibility(tab.url, { allowLoopback: false }).length) return null;
    const origin = originOf(tab.url);
    const site = this.preferences.sites.find((s) => s.origin === origin);
    if (!site) return null;
    const api = this.ports.api();
    if (
      api.state !== "ready" ||
      api.health.gatewayCredential !== "configured" ||
      api.health.generationPaused
    )
      return null;
    return { tab, site };
  }

  /** Called with every browser snapshot. Schedules at most one start, for the active document. */
  observe(snapshot: Pick<BrowserSnapshot, "tabs">) {
    const found = this.candidate(snapshot);
    const document = found ? documentOf(found.tab) : null;
    if (this.pending && this.pending.document !== document) this.clear();
    if (!found || !document || this.pending) return;
    const cancel = this.ports.timer(() => {
      this.pending = null;
      this.fire(document);
    }, autoMorphLimits.settleMs);
    this.pending = { document, cancel };
  }

  private fire(document: string) {
    const page = this.ports.browser.activeTabId
      ? this.ports.browser.capturePage(this.ports.browser.activeTabId)
      : null;
    if (!page || documentOf(page) !== document || this.attempted.has(document)) return;
    const origin = originOf(page.url);
    const site = this.preferences.sites.find((s) => s.origin === origin);
    if (!origin || !site || !this.preferences.enabled || this.paused) return;
    const now = this.ports.now();
    const last = this.lastStart.get(origin);
    if (last !== undefined && now - last < autoMorphLimits.perOriginMs) return;
    this.attempted.add(document);
    const result = this.ports.morph.automatic(page.tabId, site.objective);
    if (result === "started") {
      this.started++;
      this.lastStart.set(origin, now);
    }
  }

  /** The page proved eligible and relevant: show the automatic request's progress in Morph. */
  eligible(tabId: string) {
    if (this.ports.browser.activeTabId === tabId) this.ports.browser.setMorph(tabId, true);
  }

  /** A failed automatic request pauses Auto Morph for the session; cancellations do not. */
  progress(event: MorphEvent) {
    if (event.automatic && event.state === "failed") this.paused = true;
  }
}
