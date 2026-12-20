import { expect, test } from "vitest";
import { automaticObjective } from "./url";

test("the automatic objective names the page's own subject, without site suffixes", () => {
  expect(automaticObjective("Photosynthesis - Wikipedia", "https://en.wikipedia.org/wiki/P")).toBe(
    "Understand Photosynthesis: the main ideas, how it works, and why it matters.",
  );
  expect(automaticObjective("Hacker News", "https://news.ycombinator.com/")).toContain(
    "Understand Hacker News:",
  );
  expect(automaticObjective("  ", "https://example.org/x")).toContain("Understand example.org:");
  expect(automaticObjective(null, null)).toContain("Understand this page:");
  expect(automaticObjective("x".repeat(400), null).length).toBeLessThan(1000);
});
