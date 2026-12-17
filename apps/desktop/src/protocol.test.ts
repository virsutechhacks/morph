import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";

vi.mock("electron", () => ({ net: {}, protocol: {}, app: { isPackaged: false } }));
const { buildContentSecurityPolicy, resolveAppAsset } = await import("./protocol.js");

const root = mkdtempSync(join(tmpdir(), "morph-ui-"));
mkdirSync(join(root, "dev"), { recursive: true });
writeFileSync(join(root, "index.html"), "<html></html>");
writeFileSync(join(root, "dev", "index.html"), "<html></html>");
writeFileSync(join(root, ".morph-csp.json"), "{}");
writeFileSync(join(root, "secret.env"), "x");

describe("app protocol asset resolution", () => {
  test("serves index files for directories", () => {
    expect(resolveAppAsset("morph-app://ui/", root)).toBe(join(root, "index.html"));
    expect(resolveAppAsset("morph-app://ui/dev/", root)).toBe(join(root, "dev", "index.html"));
  });
  test.each([
    "morph-app://ui/../package.json",
    "morph-app://ui/%2e%2e/%2e%2e/etc/passwd",
    "morph-app://ui/.morph-csp.json",
    "morph-app://ui/secret.env",
    "morph-app://other/index.html",
    "file:///etc/passwd",
    "morph-app://ui/missing.js",
  ])("rejects %s", (url) => {
    expect(resolveAppAsset(url, root)).toBeNull();
  });
});

test("CSP disallows inline scripts except hashed ones", () => {
  const csp = buildContentSecurityPolicy(["'sha256-abc='"]);
  expect(csp).toContain("script-src 'self' 'sha256-abc='");
  expect(csp).not.toContain("unsafe-eval");
  expect(csp).toContain("object-src 'none'");
});
