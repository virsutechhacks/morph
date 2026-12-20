import { automaticObjective as objectiveFor } from "@morph/contracts";
/** Display helpers. They describe a URL; they never claim a site is trustworthy. */
export function splitUrl(raw: string): { host: string; rest: string; insecure: boolean } {
  try {
    const url = new URL(raw);
    const rest = `${url.pathname === "/" ? "" : url.pathname}${url.search}${url.hash}`;
    return { host: url.host.replace(/^www\./, ""), rest, insecure: url.protocol === "http:" };
  } catch {
    return { host: raw, rest: "", insecure: false };
  }
}

export function hostOf(raw: string | null): string {
  return raw ? splitUrl(raw).host : "";
}

export function tabLabel(tab: { title: string; url: string | null }): string {
  if (tab.title.trim()) return tab.title.trim();
  if (tab.url) return hostOf(tab.url) || tab.url;
  return "New Tab";
}

/** Chromium net error codes in the certificate range (-200 to -299). */
export function isCertificateError(code: number): boolean {
  return code <= -200 && code >= -299;
}

/** The placeholder objective shown before capture; main refines it by page type (P14F). */
export function automaticObjective(title: string | null | undefined, url: string | null): string {
  return objectiveFor(title, url);
}
