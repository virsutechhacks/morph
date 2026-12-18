import { type AddressClass, classifyAddress, type NetworkFacts } from "@morph/capture-engine";
import type { Session } from "electron";

/** Documents remembered per tab, for back/forward cache restores that make no request. */
const DOCUMENTS_PER_CONTENTS = 16;
const CONTENTS_TRACKED = 256;
const HOSTS_TRACKED = 512;
const PENDING_TRACKED = 256;

const withoutFragment = (value: string) => {
  const hash = value.indexOf("#");
  return hash === -1 ? value : value.slice(0, hash);
};
const hostOf = (value: string) => {
  try {
    return new URL(value).hostname.toLowerCase();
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
 */
export class NetworkOriginTracker {
  readonly #documents = new Map<number, Map<string, NetworkFacts>>();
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
      const host = hostOf(details.url);
      let address: NetworkFacts["address"] = ip ? classifyAddress(ip) : "unknown";
      if (address === "invalid") address = "unknown";
      if (host && address !== "unknown") remember(this.#hosts, host, address, HOSTS_TRACKED);
      else if (host && details.fromCache) address = this.#hosts.get(host) ?? "unknown";
      const documents = this.#documents.get(details.webContentsId) ?? new Map();
      remember(
        documents,
        withoutFragment(details.url),
        { address, authorization, status: details.statusCode || null },
        DOCUMENTS_PER_CONTENTS,
      );
      remember(this.#documents, details.webContentsId, documents, CONTENTS_TRACKED);
    });
  }

  /** What was observed for the document a tab shows, or null when nothing was. */
  facts(webContentsId: number, url: string): NetworkFacts | null {
    return this.#documents.get(webContentsId)?.get(withoutFragment(url)) ?? null;
  }

  /** Forgets a closed tab's documents. */
  release(webContentsId: number): void {
    this.#documents.delete(webContentsId);
  }
}
