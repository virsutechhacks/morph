import { describe, expect, test, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: false } }));
const { isTrustedUrl, urlOrigin } = await import("./ipc-security.js");

describe("trusted URL checks", () => {
  test("custom scheme origin is derived from protocol and host", () => {
    expect(new URL("morph-app://ui/").origin).toBe("null");
    expect(urlOrigin("morph-app://ui/dev/design-system/")).toBe("morph-app://ui");
  });
  test.each([
    ["morph-app://ui/", true],
    ["morph-app://ui/dev/", true],
    ["morph-app://evil/", false],
    ["https://example.com/", false],
    ["file:///etc/passwd", false],
    ["not a url", false],
  ])("%s trusted=%s", (url, trusted) => {
    expect(isTrustedUrl(url)).toBe(trusted);
  });
});
