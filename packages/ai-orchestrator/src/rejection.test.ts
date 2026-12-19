import { expect, test } from "vitest";
import { prompt } from "./prompt.js";
import { explain, groundingIssues, type PlanningContext } from "./rejection.js";
import { parseOutput } from "./validation.js";

const context: PlanningContext = {
  sources: 2,
  aliases: { e1: 1, "e1.0": 1, e2: 1, e3: 2, "e3.1": 2 },
  collections: [],
};
const plan = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({
    pageKind: "article",
    presentation: "comparison",
    groups: [{ role: "shared", evidence: ["e1", "e3"] }],
    interactions: [],
    relationships: [],
    uncertainty: [],
    unsupported: [],
    ...patch,
  });

test("a grounded plan has no reasons", () => {
  expect(explain(plan(), context)).toEqual([]);
});

test("code fences and invalid JSON are named", () => {
  const reasons = explain(`\`\`\`json\n${plan()}\n\`\`\``, context);
  expect(reasons.map((r) => r.kind)).toEqual(["markdown-fence", "json"]);
});

test("schema violations carry the path, code and offending value", () => {
  const reasons = explain(
    plan({ presentation: "table", groups: [{ role: "topic", evidence: ["c1"] }], note: "x" }),
    context,
  );
  expect(reasons.map((r) => [r.kind, r.path])).toEqual(
    expect.arrayContaining([
      ["schema", "presentation"],
      ["schema", "groups.0.evidence.0"],
      ["schema", "(root)"],
    ]),
  );
  expect(reasons.find((r) => r.path === "groups.0.evidence.0")?.detail).toContain('"c1"');
});

test("evidence, relationship and role problems are each reported", () => {
  const reasons = groundingIssues(
    {
      pageKind: "article",
      presentation: "comparison",
      groups: [
        { role: "shared", evidence: ["e1", "e2"] },
        { role: "distinct", evidence: ["e1", "e3"] },
        { role: "topic", evidence: ["e9"] },
      ],
      interactions: [],
      relationships: [
        { intent: "compare", left: "e1", right: "e1" },
        { intent: "compare", left: "e1", right: "e3.1" },
      ],
      uncertainty: [],
      unsupported: [],
    },
    context,
  );
  expect(reasons.map((r) => [r.kind, r.path])).toEqual([
    ["relationship-self", "relationships.0"],
    ["relationship-ungrouped", "relationships.1.right"],
    ["role-span", "groups.0"],
    ["role-span", "groups.1"],
    ["unknown-alias", "groups.2.evidence.0"],
  ]);
});

test("relationship intents misplaced under interactions are dropped; other values still fail", () => {
  const misplaced = JSON.parse(plan({ interactions: ["compare", "inspect-source"] }));
  expect(explain(JSON.stringify(misplaced), context)).toEqual([]);
  expect(parseOutput(JSON.stringify(misplaced)).interactions).toEqual(["inspect-source"]);
  expect(explain(plan({ interactions: ["zoom"] }), context).map((r) => [r.kind, r.path])).toEqual([
    ["schema", "interactions.0"],
  ]);
  expect(() => parseOutput(plan({ interactions: ["zoom"] }))).toThrow();
});

test("the policy separates presentation, relationships and local interactions", () => {
  const system = prompt("objective", { aliases: new Map(), evidence: 0, content: "{}" })
    .messages[0];
  expect(system?.content).toContain("Presentation names the overall layout intent only.");
  expect(system?.content).toContain(
    "compare links points from different sources about the same attribute",
  );
  expect(system?.content).toContain("Interactions list only local controls");
  expect(system?.content).toContain("never as interactions");
});

// The exact first-attempt response Flash returned in the AD-48 workspace verification. It holds
// only schema enum values and evidence ids, no page text, so it is kept as a regression fixture;
// the diagnostic record it came from is never committed.
const ad48Rejected =
  '{"pageKind":"article","presentation":"comparison","groups":[{"role":"topic","evidence":["e1","e7"]},{"role":"entity","evidence":["e1","e2","e3","e4","e5","e6"]},{"role":"entity","evidence":["e7","e8","e9","e10","e11","e12","e13"]},{"role":"complementary","evidence":["e1","e2","e3","e4","e5","e6","e7","e8","e9","e10","e11","e12","e13"]}],"interactions":["compare","inspect-source"],"relationships":[{"intent":"compare","left":"e1","right":"e7"},{"intent":"compare","left":"e3","right":"e12"},{"intent":"compare","left":"e5","right":"e8"}],"uncertainty":["incomplete"],"unsupported":[]}';
const ad48Context: PlanningContext = {
  sources: 2,
  aliases: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`e${i + 1}`, i < 6 ? 1 : 2])),
  collections: [],
};

test("the exact AD-48 rejected response now validates, grounds and keeps its pairings", () => {
  expect(explain(ad48Rejected, ad48Context)).toEqual([]);
  const intent = parseOutput(ad48Rejected);
  expect(intent.interactions).toEqual(["inspect-source"]);
  expect(intent.relationships).toEqual([
    { intent: "compare", left: "e1", right: "e7" },
    { intent: "compare", left: "e3", right: "e12" },
    { intent: "compare", left: "e5", right: "e8" },
  ]);
  expect(groundingIssues(intent, ad48Context)).toEqual([]);
  // The same response with an unknown capability in its place is still rejected.
  const unknown = ad48Rejected.replace('["compare","inspect-source"]', '["navigate"]');
  expect(explain(unknown, ad48Context).map((r) => [r.kind, r.path])).toEqual([
    ["schema", "interactions.0"],
  ]);
  expect(() => parseOutput(unknown)).toThrow();
});
