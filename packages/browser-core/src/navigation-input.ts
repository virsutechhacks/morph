import { MAX_URL_LENGTH, type SearchEngine } from "@morph/contracts";

export type NavigationTarget =
  | { kind: "url"; url: string }
  | { kind: "search"; url: string; query: string }
  | { kind: "rejected"; reason: "empty" | "too-long" | "unsupported-scheme"; scheme?: string };

const SEARCH_TEMPLATES: Record<SearchEngine, string> = {
  duckduckgo: "https://duckduckgo.com/?q=",
  google: "https://www.google.com/search?q=",
  bing: "https://www.bing.com/search?q=",
  brave: "https://search.brave.com/search?q=",
};

export const searchEngineLabels: Record<SearchEngine, string> = {
  duckduckgo: "DuckDuckGo",
  google: "Google",
  bing: "Bing",
  brave: "Brave Search",
};

export function searchUrl(query: string, engine: SearchEngine): string {
  return SEARCH_TEMPLATES[engine] + encodeURIComponent(query);
}

/** Only web documents may load in a browsing view. Everything else is refused, not reinterpreted. */
export function isNavigableWebUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export function urlScheme(raw: string): string | null {
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(raw.trim());
  return match?.[1] ? match[1].toLowerCase() : null;
}

const HOST_PORT = /^[a-z0-9.-]+:\d{1,5}(?:[/?#]|$)/i;
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?(?:[/?#].*)?$/;
const LOCALHOST = /^localhost(?::\d{1,5})?(?:[/?#].*)?$/i;
const DOMAIN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}\.?(?::\d{1,5})?(?:[/?#].*)?$/i;

/**
 * Resolves address-field or palette input into a web URL or a search.
 * Explicit non-web schemes (file:, javascript:, data:, chrome:, morph-app: ...) are rejected.
 */
export function resolveNavigationInput(input: string, engine: SearchEngine): NavigationTarget {
  const text = input.trim();
  if (text.length === 0) return { kind: "rejected", reason: "empty" };
  if (text.length > MAX_URL_LENGTH) return { kind: "rejected", reason: "too-long" };

  const scheme = urlScheme(text);
  if (scheme && !HOST_PORT.test(text)) {
    if (scheme === "http" || scheme === "https") {
      return isNavigableWebUrl(text)
        ? { kind: "url", url: new URL(text).href }
        : { kind: "search", url: searchUrl(text, engine), query: text };
    }
    return { kind: "rejected", reason: "unsupported-scheme", scheme };
  }

  if (!/\s/.test(text)) {
    if (LOCALHOST.test(text) || IPV4.test(text)) return toUrl(`http://${text}`, text, engine);
    if (HOST_PORT.test(text) || DOMAIN.test(text)) return toUrl(`https://${text}`, text, engine);
  }
  return { kind: "search", url: searchUrl(text, engine), query: text };
}

function toUrl(candidate: string, text: string, engine: SearchEngine): NavigationTarget {
  return isNavigableWebUrl(candidate)
    ? { kind: "url", url: new URL(candidate).href }
    : { kind: "search", url: searchUrl(text, engine), query: text };
}

/** True when two URLs differ only by fragment: an anchor jump, not a new route (SYSTEM.md). */
export function isFragmentOnlyChange(previous: string | null, next: string): boolean {
  if (!previous) return false;
  try {
    const a = new URL(previous);
    const b = new URL(next);
    a.hash = "";
    b.hash = "";
    return a.href === b.href;
  } catch {
    return false;
  }
}

/** Human-readable reason for a rejected navigation; never claims more than is known. */
export function describeRejection(target: Extract<NavigationTarget, { kind: "rejected" }>): string {
  switch (target.reason) {
    case "empty":
      return "Enter a web address or search.";
    case "too-long":
      return "That address is too long.";
    case "unsupported-scheme":
      return `MORPH opens web pages only. ${target.scheme ?? "This"}: addresses are not supported.`;
  }
}
