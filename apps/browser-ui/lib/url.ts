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

/**
 * The objective Morph uses when it starts without asking (P14E): the page's own subject, from
 * its title (site suffixes removed) or host. Public page metadata only; editable through Refine.
 */
export function automaticObjective(title: string | null | undefined, url: string | null): string {
  const subject =
    (title ?? "")
      .split(/\s+[-–—|·:]\s+/)[0]
      ?.replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || hostOf(url);
  return `Understand ${subject || "this page"}: the main ideas, how it works, and why it matters.`;
}
