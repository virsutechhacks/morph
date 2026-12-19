import { describe, expect, test, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: false } }));
const { isTrustedSender, isTrustedUrl, urlOrigin } = await import("./ipc-security.js");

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

describe("IPC sender validation (AD-10, P13-05)", () => {
  type Event = Parameters<typeof isTrustedSender>[0];
  const event = (id: number, url: string | null, subframe = false) =>
    ({
      sender: { id },
      senderFrame: url === null ? null : { url, parent: subframe ? {} : null },
    }) as unknown as Event;
  const trusted = new Set([7]);
  test("accepts only the main frame of a trusted window at the app origin", () => {
    expect(isTrustedSender(event(7, "morph-app://ui/"), trusted)).toBe(true);
  });
  test.each([
    ["an untrusted webContents, such as a website view", event(9, "morph-app://ui/")],
    ["a subframe of the trusted window", event(7, "morph-app://ui/", true)],
    ["a trusted window navigated to a website", event(7, "https://example.com/")],
    ["a destroyed or missing frame", event(7, null)],
    ["a look-alike custom host", event(7, "morph-app://evil/")],
  ])("rejects %s", (_name, sender) => {
    expect(isTrustedSender(sender, trusted)).toBe(false);
  });
});
