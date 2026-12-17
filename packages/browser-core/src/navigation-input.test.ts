import { describe, expect, test } from "vitest";
import {
  isFragmentOnlyChange,
  isNavigableWebUrl,
  resolveNavigationInput,
} from "./navigation-input.js";

const resolve = (input: string) => resolveNavigationInput(input, "duckduckgo");

describe("resolveNavigationInput", () => {
  test.each([
    ["https://example.com/a?b=1", "https://example.com/a?b=1"],
    ["HTTP://Example.com", "http://example.com/"],
    ["example.com", "https://example.com/"],
    ["sub.example.co.uk/path?q=1#x", "https://sub.example.co.uk/path?q=1#x"],
    ["localhost:3000", "http://localhost:3000/"],
    ["localhost", "http://localhost/"],
    ["127.0.0.1:8080/x", "http://127.0.0.1:8080/x"],
  ])("%s is a URL", (input, expected) => {
    expect(resolve(input)).toEqual({ kind: "url", url: expected });
  });

  test.each(["what is morph", "electron", "hello.", "a b.com"])("%s is a search", (input) => {
    const target = resolve(input);
    expect(target.kind).toBe("search");
    if (target.kind === "search")
      expect(target.url).toBe(`https://duckduckgo.com/?q=${encodeURIComponent(input)}`);
  });

  test.each([
    ["javascript:alert(1)", "javascript"],
    ["file:///etc/passwd", "file"],
    ["data:text/html,hi", "data"],
    ["chrome://settings", "chrome"],
    ["morph-app://ui/", "morph-app"],
    ["view-source:https://example.com", "view-source"],
  ])("%s is rejected", (input, scheme) => {
    expect(resolve(input)).toEqual({ kind: "rejected", reason: "unsupported-scheme", scheme });
  });

  test("empty and oversized input", () => {
    expect(resolve("   ")).toEqual({ kind: "rejected", reason: "empty" });
    expect(resolve(`https://a.com/${"x".repeat(9000)}`)).toMatchObject({ reason: "too-long" });
  });

  test("engines", () => {
    expect(resolveNavigationInput("q", "google")).toMatchObject({
      url: "https://www.google.com/search?q=q",
    });
    expect(resolveNavigationInput("q", "brave")).toMatchObject({
      url: "https://search.brave.com/search?q=q",
    });
  });
});

describe("helpers", () => {
  test("web URL check", () => {
    expect(isNavigableWebUrl("https://a.com")).toBe(true);
    expect(isNavigableWebUrl("about:blank")).toBe(false);
    expect(isNavigableWebUrl("http://")).toBe(false);
  });
  test("fragment-only change", () => {
    expect(isFragmentOnlyChange("https://a.com/x#1", "https://a.com/x#2")).toBe(true);
    expect(isFragmentOnlyChange("https://a.com/x", "https://a.com/y")).toBe(false);
    expect(isFragmentOnlyChange(null, "https://a.com/")).toBe(false);
  });
});
