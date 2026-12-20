import { expect, test } from "vitest";
import { automaticObjective, contentTerms, objectiveRequirements } from "./objective.js";

test("decomposes an objective into its meaningful requirements", () => {
  expect(
    objectiveRequirements(
      "Learn how photosynthesis works: its stages, where it happens in the cell, and why it matters for life on Earth.",
    ).map(({ id, text, terms }) => [id, text, terms]),
  ).toEqual([
    ["r1", "Learn how photosynthesis works", ["photosynthesis"]],
    ["r2", "its stages", ["stages", "stage"]],
    ["r3", "where it happens in the cell", ["cell"]],
    ["r4", "why it matters for life on Earth", ["life", "earth"]],
  ]);
});
test("single-part, common-word and oversized objectives", () => {
  expect(objectiveRequirements("Compare laptop prices").map((r) => r.text)).toEqual([
    "Compare laptop prices",
  ]);
  // A part made of common words keeps the subject terms instead of disappearing.
  expect(objectiveRequirements("Orchids: how they work, and why it matters")).toEqual([
    { id: "r1", text: "Orchids", terms: ["orchids", "orchid"] },
    { id: "r2", text: "how they work", terms: ["orchids", "orchid"] },
    { id: "r3", text: "why it matters", terms: ["orchids", "orchid"] },
  ]);
  expect(objectiveRequirements("a, b, c; d, e: f, g, h").length).toBe(0);
  expect(objectiveRequirements("one; two; three; four; five; six; seven").length).toBe(5);
  expect(contentTerms("Processes and boxes")).toEqual([
    "processes",
    "processe",
    "process",
    "boxes",
    "boxe",
    "box",
  ]);
});

test("the automatic objective suits the captured page's structure (P14F)", () => {
  expect(
    automaticObjective("Pluto - Wikipedia", "https://en.wikipedia.org/wiki/Pluto", "article"),
  ).toBe("Understand Pluto: the main ideas, how it works, and why it matters.");
  expect(automaticObjective("Hacker News", "https://news.ycombinator.com/", "listing")).toBe(
    "Browse Hacker News: the notable items, their key details, and how they compare.",
  );
  expect(
    automaticObjective("Array.prototype.map() - JavaScript | MDN", "https://x.org", "code"),
  ).toContain("Learn Array.prototype.map(): what it does");
  expect(automaticObjective("", "https://www.example.org/a", "data")).toContain(
    "Explore example.org:",
  );
  expect(
    objectiveRequirements(automaticObjective("Hacker News", null, "listing")).length,
  ).toBeGreaterThan(1);
});
