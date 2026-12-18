import type { CaptureSignals, IneligibleReason } from "@morph/contracts";
import { hasSensitiveParams } from "@morph/page-graph";
import { type AddressClass, classifyAddress } from "./ip.js";

/**
 * Capture eligibility (AD-42): capture is limited to public pages, and uncertain eligibility is
 * treated as ineligible. Three independent policies each return the reasons they deny capture;
 * a page is eligible only when all three return none.
 */
export interface EligibilityOptions {
  /**
   * Development and test builds only: allow http://localhost and loopback addresses so that local
   * fixtures can be captured. Never enabled in a packaged build.
   */
  allowLoopback: boolean;
}

/** Host names that only resolve inside a private network. */
const PRIVATE_SUFFIXES = [
  ".local",
  ".localhost",
  ".internal",
  ".intranet",
  ".lan",
  ".home",
  ".corp",
  ".private",
  ".home.arpa",
  ".localdomain",
];

const isLoopbackHost = (host: string) =>
  host === "localhost" || host.endsWith(".localhost") || classifyAddress(host) === "loopback";

/** URL policy: transport, host and URL-borne credentials, decided before anything runs. */
export function urlEligibility(value: string, options: EligibilityOptions): IneligibleReason[] {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return ["not-web-page"];
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return ["not-web-page"];
  const reasons: IneligibleReason[] = [];
  const host = url.hostname.toLowerCase();
  const loopbackAllowed = options.allowLoopback && isLoopbackHost(host);
  if (url.protocol === "http:" && !loopbackAllowed) reasons.push("insecure-transport");
  if (url.username || url.password) reasons.push("credentials-in-url");
  if (!loopbackAllowed) {
    const address = classifyAddress(host);
    const named = address === "invalid";
    if (
      (!named && address !== "public") ||
      (named && (!host.includes(".") || PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))))
    )
      reasons.push("private-network");
  }
  const fragment = new URL(`https://fragment.invalid/?${url.hash.slice(1)}`);
  if (hasSensitiveParams(url) || (url.hash.includes("=") && hasSensitiveParams(fragment)))
    reasons.push("sensitive-url-parameters");
  return reasons;
}

/** What the browsing session observed about the request that produced the current document. */
export interface NetworkFacts {
  /** Class of the peer that served the document; "unknown" when it could not be observed. */
  address: AddressClass | "unknown";
  /** The request carried an Authorization header. */
  authorization: boolean;
  /** The final response status, or null when unknown. */
  status: number | null;
}

/** Network policy: the document must come verifiably from a public peer without credentials. */
export function networkEligibility(
  facts: NetworkFacts | null,
  url: string,
  options: EligibilityOptions,
): IneligibleReason[] {
  if (!facts) return ["unverified-origin"];
  const reasons: IneligibleReason[] = [];
  let loopbackAllowed = false;
  try {
    loopbackAllowed = options.allowLoopback && isLoopbackHost(new URL(url).hostname);
  } catch {
    return ["not-web-page"];
  }
  if (facts.address === "unknown" || facts.address === "invalid") reasons.push("unverified-origin");
  else if (facts.address === "private") reasons.push("private-network");
  else if (facts.address === "loopback" && !loopbackAllowed) reasons.push("private-network");
  if (facts.authorization) reasons.push("authenticated-request");
  if (facts.status === 401 || facts.status === 407) reasons.push("authentication-required");
  return reasons;
}

/** Document policy: what the extractor observed in the rendered page. */
export function documentEligibility(
  signals: CaptureSignals,
  contentType: string,
): IneligibleReason[] {
  const reasons: IneligibleReason[] = [];
  if (!/^(?:text\/html|application\/xhtml\+xml)$/i.test(contentType))
    reasons.push("unsupported-document");
  if (signals.visiblePasswordFields > 0 || signals.oneTimeCodeFields > 0)
    reasons.push("credential-form");
  if (signals.paymentFields > 0) reasons.push("payment-form");
  if (signals.signedIn) reasons.push("signed-in");
  if (signals.noAi) reasons.push("site-restriction");
  return reasons;
}

/** Reasons in a stable order without duplicates. */
export const mergeReasons = (...lists: IneligibleReason[][]): IneligibleReason[] => [
  ...new Set(lists.flat()),
];
