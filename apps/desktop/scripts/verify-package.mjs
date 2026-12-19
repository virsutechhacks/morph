// Read the actual ASAR index independently of electron-builder's file matcher.
// Report counts only. A rejected filename or byte sequence could itself be sensitive.
import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "release/mac-arm64/MORPH.app", "Contents");
const resources = join(root, "Resources");
const verify = (ok, rule) => {
  if (!ok) throw new Error(`Package verification failed: ${rule}`);
};
const plist = (key) =>
  execFileSync("/usr/bin/plutil", ["-extract", key, "raw", join(root, "Info.plist")], {
    encoding: "utf8",
  }).trim();
verify(plist("CFBundleName") === "MORPH" && plist("CFBundleExecutable") === "MORPH", "product");
verify(
  execFileSync("/usr/bin/lipo", ["-archs", join(root, "MacOS/MORPH")], {
    encoding: "utf8",
  }).trim() === "arm64",
  "architecture",
);
const icon = plist("CFBundleIconFile");
verify(readFileSync(join(resources, icon)).subarray(0, 4).toString() === "icns", "icon");
const safeName = (path) =>
  verify(
    !/(^|\/)(\.env(?:[./]|$)|\.p\w*-budget|\.planning-diagnostics|\.git\/|saved-evidence|browser-session\.json|preferences\.json)|\.(?:sqlite3?|db)(?:-shm|-wal)?$|\.(?:jsonl|log|key|pem|p12|map|tsx?|cts|mts|tsbuildinfo)$/i.test(
      path,
    ),
    "private or development file",
  );
const scan = (bytes) =>
  verify(
    !/(?:sk-th-|pk-th-|sk-proj-)[\w-]{16,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|THESYS_API_KEY\s*=\s*["']?[\w-]{16,}/.test(
      bytes.toString("latin1"),
    ) && !bytes.includes("SQLite format 3\0"),
    "sensitive bytes",
  );
const asar = readFileSync(join(resources, "app.asar"));
scan(asar);
const index = JSON.parse(asar.toString("utf8", 16, 16 + asar.readUInt32LE(12)));
const native = "node_modules/better-sqlite3/prebuilds/darwin-arm64.node";
const files = new Set();
function inspect(node, prefix = "") {
  for (const [name, entry] of Object.entries(node.files)) {
    const path = prefix + name;
    safeName(path);
    verify(!entry.link && !name.includes("/") && name !== "..", "archive path");
    if (entry.files) {
      inspect(entry, `${path}/`);
      continue;
    }
    if (!path.startsWith("node_modules/") || path.startsWith("node_modules/@morph/"))
      verify(
        /^(?:node_modules\/@morph\/[\w-]+\/)?(?:package\.json|dist\/(?:[\w-]+\/)*(?:[\w-]+\.(?:c?js)|library\.spec\.json))$/.test(
          path,
        ),
        "application allowlist",
      );
    if (path.endsWith(".node")) verify(path === native, "native module");
    files.add(path);
  }
}
inspect(index);
for (const required of [
  "dist/main.js",
  "dist/preload.cjs",
  "node_modules/@morph/api/dist/utility-entry.js",
  native,
])
  verify(files.has(required), "runtime entry");
const disk = new Set();
function walk(dir, prefix = "") {
  for (const name of readdirSync(dir)) {
    const path = prefix + name;
    const file = join(dir, name);
    const stat = lstatSync(file);
    verify(!stat.isSymbolicLink(), "resource link");
    safeName(path);
    if (stat.isDirectory()) {
      walk(file, `${path}/`);
      continue;
    }
    if (path === "app.asar") continue;
    if (path.startsWith("ui/"))
      verify(
        /^ui\/(?:index\.html|\.morph-csp\.json|_next\/static\/[\w./~-]+\.(?:css|js|woff2?))$/.test(
          path,
        ),
        "UI allowlist",
      );
    else if (path.startsWith("app.asar.unpacked/"))
      verify(
        /^app\.asar\.unpacked\/node_modules\/better-sqlite3\/(?:LICENSE|package\.json|lib\/[\w./-]+\.js|prebuilds\/darwin-arm64\.node)$/.test(
          path,
        ),
        "unpacked allowlist",
      );
    else
      verify(
        path === icon ||
          /^(?:LICENSE\.electron\.txt|LICENSES\.chromium\.html|[\w-]+\.lproj\/locale\.pak)$/.test(
            path,
          ),
        "resource allowlist",
      );
    if (path.endsWith(".node"))
      verify(
        execFileSync("/usr/bin/lipo", ["-archs", file], { encoding: "utf8" }).trim() === "arm64",
        "SQLite architecture",
      );
    else scan(readFileSync(file));
    disk.add(path);
  }
}
walk(resources);
for (const path of ["ui/.morph-csp.json", "ui/index.html", `app.asar.unpacked/${native}`])
  verify(disk.has(path), "resource entry");
console.info({
  product: "MORPH",
  arch: "arm64",
  icon,
  archiveFiles: files.size,
  resourceFiles: disk.size,
});
