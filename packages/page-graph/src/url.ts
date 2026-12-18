import { captureLimits, type GraphLink } from "@morph/contracts";

/**
 * Query parameters that carry credentials whatever their value. A URL with one is a secret
 * capability (a sign-in link, a signed download), never public evidence.
 */
const CREDENTIAL_PARAMS = new Set([
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "auth",
  "auth_token",
  "authtoken",
  "authorization",
  "session",
  "sessionid",
  "session_id",
  "sid",
  "jsessionid",
  "phpsessid",
  "password",
  "passwd",
  "pwd",
  "secret",
  "client_secret",
  "api_key",
  "apikey",
  "signature",
  "x-amz-signature",
  "x-amz-credential",
  "x-amz-security-token",
  "x-goog-signature",
  "x-goog-credential",
  "otp",
]);
/** Parameters that carry credentials only when their value looks like a token. */
const TOKEN_SHAPED_PARAMS = new Set(["key", "code", "sig", "state", "ticket", "hash", "t"]);
const tokenShaped = (value: string) =>
  value.length >= 16 && /[A-Za-z]/.test(value) && /\d/.test(value);

/** Tracking parameters ignored for identity (never removed from actual URLs). */
const TRACKING_PARAMS =
  /^(?:utm_[a-z_]+|gclid|dclid|fbclid|msclkid|mc_cid|mc_eid|igshid|yclid|_ga|_gl|ref_src|ref_url)$/i;

export function hasSensitiveParams(url: URL): boolean {
  for (const [name, value] of url.searchParams) {
    const key = name.toLowerCase();
    if (CREDENTIAL_PARAMS.has(key) && value !== "") return true;
    if (TOKEN_SHAPED_PARAMS.has(key) && tokenShaped(value)) return true;
  }
  return false;
}

export const parseUrl = (value: string, base?: URL): URL | null => {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
};

const withoutHash = (url: URL) => url.href.slice(0, url.href.length - url.hash.length);

/** Same host, or one host is a subdomain of the other. Conservative without a suffix list. */
function sameSite(a: string, b: string): boolean {
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/**
 * A link target that may appear in the graph: http(s), no embedded credentials, no credential
 * query parameters, bounded length. Returns null for anything else (javascript:, data:, mailto:,
 * signed URLs ...), which the caller counts as excluded.
 */
export function verifyLink(href: string, text: string, page: URL): GraphLink | null {
  const url = parseUrl(href, page);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  if (url.username || url.password || hasSensitiveParams(url)) return null;
  if (url.href.length > captureLimits.maxUrl) return null;
  const relation =
    withoutHash(url) === withoutHash(page)
      ? "same-document"
      : sameSite(url.hostname, page.hostname)
        ? "same-site"
        : "external";
  return { text, url: url.href, relation };
}

/**
 * Identity for deduplication: lower-case host, no default port, no fragment, tracking parameters
 * dropped and the rest sorted. The actual URL is kept separately and never rewritten.
 */
export function canonicalIdentity(value: string): string {
  const url = parseUrl(value);
  if (!url) return value;
  url.hash = "";
  const params = [...url.searchParams].filter(([name]) => !TRACKING_PARAMS.test(name));
  params.sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1));
  url.search = new URLSearchParams(params).toString();
  return url.href;
}

/** A page's declared canonical URL counts only when it stays on the page's own origin. */
export function declaredCanonical(declared: string | null, page: URL): string | null {
  if (!declared) return null;
  const url = parseUrl(declared, page);
  return url && url.origin === page.origin ? url.href : null;
}
