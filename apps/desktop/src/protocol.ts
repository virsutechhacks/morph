import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { net, protocol } from "electron";
import { APP_HOST, APP_SCHEME } from "./paths.js";

/** Must run before app ready. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

const allowedExtensions = new Set([
  ".html",
  ".js",
  ".css",
  ".woff2",
  ".woff",
  ".txt",
  ".json",
  ".svg",
  ".png",
  ".ico",
  ".webp",
]);

/** Maps an app URL to a file inside root, rejecting traversal, dotfiles and unknown types. */
export function resolveAppAsset(rawUrl: string, root: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (rel.includes("\0") || rel.split("/").some((seg) => seg.startsWith("."))) return null;
  if (rel.endsWith("/")) rel += "index.html";
  const full = resolve(root, `.${rel}`);
  if (!full.startsWith(root + sep)) return null;
  if (!allowedExtensions.has(extname(full))) return null;
  if (!existsSync(full) || !statSync(full).isFile()) return null;
  return full;
}

export function buildContentSecurityPolicy(scriptHashes: readonly string[]): string {
  return [
    "default-src 'none'",
    `script-src 'self' ${scriptHashes.join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join("; ");
}

function loadScriptHashes(root: string): string[] {
  const file = join(root, ".morph-csp.json");
  if (!existsSync(file))
    throw new Error("Missing .morph-csp.json; build browser-ui with its CSP step");
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  const hashes = (parsed as { scriptHashes?: unknown }).scriptHashes;
  if (
    !Array.isArray(hashes) ||
    !hashes.every((h) => typeof h === "string" && /^'sha256-[A-Za-z0-9+/=]+'$/.test(h))
  ) {
    throw new Error("Invalid .morph-csp.json");
  }
  return hashes as string[];
}

/** Serves the static export with a strict CSP. Must run after app ready. */
export function handleAppScheme(root: string): void {
  const csp = buildContentSecurityPolicy(loadScriptHashes(root));
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveAppAsset(request.url, root);
    if (!file) return new Response("Not found", { status: 404 });
    const upstream = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(upstream.headers);
    headers.set("Content-Security-Policy", csp);
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(upstream.body, { status: upstream.status, headers });
  });
}
