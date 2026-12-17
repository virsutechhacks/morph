// Computes SHA-256 hashes of inline <script> blocks in the static export so Electron can
// serve a strict CSP (script-src 'self' + hashes) without 'unsafe-inline'.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const outDir = resolve(import.meta.dirname, "../out");
const hashes = new Set<string>();
const walk = (dir: string): void => {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path);
    else if (path.endsWith(".html")) {
      const html = readFileSync(path, "utf8");
      for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
        const body = m[1] ?? "";
        if (body.length > 0)
          hashes.add(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
      }
    }
  }
};
walk(outDir);
writeFileSync(
  join(outDir, ".morph-csp.json"),
  JSON.stringify({ scriptHashes: [...hashes].sort() }, null, 2),
);
console.log(`CSP: ${hashes.size} inline script hashes written to out/.morph-csp.json`);
