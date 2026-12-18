import { type AddressClass, classifyAddress, type NetworkFacts } from "@morph/capture-engine";
import type { Session, WebContents } from "electron";

/** Responses remembered per tab, for back/forward cache restores that make no request. */
const RESPONSES_PER_CONTENTS = 16;
const CONTENTS_TRACKED = 256;
const HOSTS_TRACKED = 512;
const PENDING_TRACKED = 256;

const withoutFragment = (value: string) => {
  const hash = value.indexOf("#");
  return hash === -1 ? value : value.slice(0, hash);
};
const parse = (value: string) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};
const remember = <K, V>(map: Map<K, V>, key: K, value: V, bound: number) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > bound) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
};

/**
 * Observes main-frame requests in the browsing session to learn where each document came from:
 * the peer address class, whether the request carried an Authorization header, and the status.
 * Capture eligibility uses it to restrict capture to documents served by public peers without
 * credentials (AD-42). Nothing about requests is stored beyond these facts, in memory only.
 *
 * Facts belong to the committed document, not to a URL: same-document navigations
 * (history.pushState, fragments) change the address without a new response, yet the content is
 * still the document that response delivered, on the same origin.
 */
export class NetworkOriginTracker {
  /** Recent main-frame responses per tab, by URL without fragment. */
  readonly #responses = new Map<number, Map<string, NetworkFacts>>();
  /** The document each tab has committed, with the facts of the response that delivered it. */
  readonly #committed = new Map<number, { origin: string; facts: NetworkFacts }>();
  /** Last address class seen per host, for documents served from the HTTP cache. */
  readonly #hosts = new Map<string, AddressClass>();
  readonly #authorized = new Map<number, boolean>();

  constructor(session: Session) {
    const filter = { urls: ["http://*/*", "https://*/*"], types: ["mainFrame" as const] };
    session.webRequest.onSendHeaders(filter, (details) => {
      const authorization = Object.keys(details.requestHeaders).some(
        (name) =>
          name.toLowerCase() === "authorization" || name.toLowerCase() === "proxy-authorization",
      );
      remember(this.#authorized, details.id, authorization, PENDING_TRACKED);
    });
    session.webRequest.onResponseStarted(filter, (details) => {
      const authorization = this.#authorized.get(details.id) ?? false;
      this.#authorized.delete(details.id);
      if (details.webContentsId === undefined) return;
      // Chromium reports the peer address here, though Electron's typings omit it.
      const ip = (details as { ip?: string }).ip;
      const host = parse(details.url)?.hostname.toLowerCase() ?? null;
      let address: NetworkFacts["address"] = ip ? classifyAddress(ip) : "unknown";
      if (address === "invalid") address = "unknown";
      if (host && address !== "unknown") remember(this.#hosts, host, address, HOSTS_TRACKED);
      else if (host && details.fromCache) address = this.#hosts.get(host) ?? "unknown";
      const responses = this.#responses.get(details.webContentsId) ?? new Map();
      remember(
        responses,
        withoutFragment(details.url),
        { address, authorization, status: details.statusCode || null },
        RESPONSES_PER_CONTENTS,
      );
      remember(this.#responses, details.webContentsId, responses, CONTENTS_TRACKED);
    });
  }

  /** Follows a website tab's committed documents until it is destroyed. */
  track(contents: WebContents): void {
    const id = contents.id;
    // Main-frame cross-document commits only; same-document navigations keep the document.
    contents.on("did-navigate", (_event, url) => this.#commit(id, url));
    contents.once("destroyed", () => this.release(id));
  }

  #commit(webContentsId: number, url: string): void {
    // The committing response was observed before the commit; a restore from the back/forward
    // cache finds the response that first delivered the document. Nothing observed, nothing known.
    const facts = this.#responses.get(webContentsId)?.get(withoutFragment(url));
    const origin = parse(url)?.origin;
    if (facts && origin && origin !== "null")
      remember(this.#committed, webContentsId, { origin, facts }, CONTENTS_TRACKED);
    else this.#committed.delete(webContentsId);
  }

  /**
   * What was observed for the document a tab shows at url, or null when nothing was. A URL on
   * another origin cannot belong to the committed document.
   */
  facts(webContentsId: number, url: string): NetworkFacts | null {
    const committed = this.#committed.get(webContentsId);
    return committed && parse(url)?.origin === committed.origin ? committed.facts : null;
  }

  /** Forgets a closed tab's documents. */
  release(webContentsId: number): void {
    this.#responses.delete(webContentsId);
    this.#committed.delete(webContentsId);
  }
}
