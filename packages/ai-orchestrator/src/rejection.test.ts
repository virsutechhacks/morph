import { expect, test } from "vitest";
import { prompt } from "./prompt.js";
import { explain, groundingIssues, type PlanningContext, repairFeedback } from "./rejection.js";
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
  const reasons = explain(`\`\`\`txt\n${plan()}\n\`\`\``, context);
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

test("repair feedback names rules by path and code, never by offending value (AD-49)", () => {
  // The two reasons the live P13 workspace run retained.
  expect(
    repairFeedback([
      { kind: "markdown-fence", path: "(root)", detail: "wrapped in a code fence" },
      { kind: "json", path: "(root)", detail: "Unexpected token '`', \"```json {\" is not valid" },
      { kind: "relationship-ungrouped", path: "relationships.2.right", detail: "e11 is not cited" },
    ]),
  ).toEqual([
    "The response was wrapped in a markdown code fence. Return the raw JSON object only.",
    "The response was not one valid JSON object.",
    "relationships.2.right names an id that no group cites. Cite it in a group or remove that relationship.",
  ]);
  const schema = explain(plan({ presentation: "secret page words" }), context);
  const lines = repairFeedback(schema);
  expect(lines).toEqual(["Field presentation does not match the schema (invalid_value)."]);
  expect(lines.join(" ")).not.toContain("secret");
});

// The exact two responses the AD-49 live workspace run rejected (retained, then pinned here). Both
// hold only schema enum values and evidence ids, no page text. The first was valid and grounded
// inside a markdown fence; the repair named an id no group cites. AD-50 accepts the first only.
const ad49Context: PlanningContext = {
  sources: 2,
  aliases: {
    e1: 1,
    e2: 1,
    e3: 1,
    e4: 1,
    e5: 1,
    e6: 1,
    e7: 2,
    e8: 2,
    e9: 2,
    e10: 2,
    e11: 2,
    e12: 2,
    e13: 2,
  },
  collections: [],
};
const ad49Fenced =
  '```json\n{\n  "pageKind": "article",\n  "presentation": "comparison",\n  "groups": [\n    {\n      "role": "topic",\n      "evidence": [\n        "e1",\n        "e7"\n      ]\n    },\n    {\n      "role": "distinct",\n      "evidence": [\n        "e1",\n        "e2",\n        "e3",\n        "e4",\n        "e5",\n        "e6"\n      ]\n    },\n    {\n      "role": "distinct",\n      "evidence": [\n        "e7",\n        "e8",\n        "e9",\n        "e10",\n        "e11",\n        "e12",\n        "e13"\n      ]\n    }\n  ],\n  "interactions": [\n    "select",\n    "inspect-source"\n  ],\n  "relationships": [\n    {\n      "intent": "compare",\n      "left": "e1",\n      "right": "e7"\n    },\n    {\n      "intent": "compare",\n      "left": "e3",\n      "right": "e12"\n    },\n    {\n      "intent": "inspect-together",\n      "left": "e4",\n      "right": "e5"\n    },\n    {\n      "intent": "inspect-together",\n      "left": "e8",\n      "right": "e9"\n    }\n  ],\n  "uncertainty": [\n    "incomplete"\n  ],\n  "unsupported": []\n}\n```';
const ad49Ungrouped =
  '{"pageKind":"article","presentation":"comparison","groups":[{"role":"shared","evidence":["e1","e7"]},{"role":"shared","evidence":["e3","e12"]},{"role":"complementary","evidence":["e2","e8","e9","e10"]},{"role":"complementary","evidence":["e4","e5","e6","e13"]}],"interactions":["select","inspect-source"],"relationships":[{"intent":"compare","left":"e1","right":"e7"},{"intent":"compare","left":"e3","right":"e12"},{"intent":"inspect-together","left":"e7","right":"e11"}],"uncertainty":["incomplete"],"unsupported":[]}';

test("AD-50 accepts the grounded AD-49 plan but rejects its ungrounded repair", () => {
  expect(explain(ad49Fenced, ad49Context)).toEqual([]);
  const parsed = parseOutput(ad49Fenced);
  expect(parsed.interactions).toEqual(["select", "inspect-source"]);
  expect(parsed.relationships.filter((r) => r.intent === "compare")).toHaveLength(2);
  expect(parseOutput(ad49Fenced.replaceAll("\n", "\r\n"))).toEqual(parsed);
  const ungrouped = explain(ad49Ungrouped, ad49Context);
  expect(ungrouped.map((r) => [r.kind, r.path])).toEqual([
    ["relationship-ungrouped", "relationships.2.right"],
  ]);
  expect(repairFeedback(ungrouped)).toEqual([
    "relationships.2.right names an id that no group cites. Cite it in a group or remove that relationship.",
  ]);
});

test("a fence cannot hide prose, extra objects, invalid evidence or capabilities", () => {
  const wrap = (body: string) => `\`\`\`json\n${body}\n\`\`\``;
  for (const invalid of [
    `intro ${ad49Fenced}`,
    `${ad49Fenced} extra`,
    `${ad49Fenced}\n${ad49Fenced}`,
    wrap(ad49Fenced),
    wrap("{} {}"),
    wrap("{"),
    ad49Fenced.slice(0, -1),
    ad49Fenced.replace("select", "navigate"),
    wrap(" ".repeat(32768) + ad48Rejected),
  ]) {
    expect(() => parseOutput(invalid)).toThrow();
    expect(explain(invalid, ad49Context).length).toBeGreaterThan(0);
  }
  expect(parseOutput(wrap(ad48Rejected)).interactions).toEqual(["inspect-source"]);
  expect(explain(wrap(ad49Ungrouped), ad49Context)[0]?.kind).toBe("relationship-ungrouped");
  expect(
    explain(ad49Fenced.replace('"e1"', '"e99"'), ad49Context).some(
      (r) => r.kind === "unknown-alias",
    ),
  ).toBe(true);
});

test("plan v2 experience fields are grounded: aliases, media, requirements and coverage", () => {
  const v2: PlanningContext = { ...context, media: ["m1"], requirements: ["r1", "r2"] };
  const good = plan({
    pattern: "explainer",
    primary: ["e1"],
    stages: ["e1", "e2"],
    media: ["m1"],
    coverage: [
      { requirement: "r1", status: "supported", evidence: ["e1"] },
      { requirement: "r2", status: "unsupported", evidence: [] },
    ],
  });
  expect(explain(good, v2)).toEqual([]);
  expect(parseOutput(good).pattern).toBe("explainer");
  const bad = plan({
    primary: ["e9"],
    stages: ["e2", "e7"],
    media: ["m1", "m4"],
    coverage: [
      { requirement: "r1", status: "supported", evidence: [] },
      { requirement: "r2", status: "unsupported", evidence: ["e1"] },
      { requirement: "r5", status: "partial", evidence: ["e1"] },
      { requirement: "r1", status: "partial", evidence: ["e2"] },
    ],
  });
  expect(explain(bad, v2).map((r) => [r.kind, r.path])).toEqual(
    expect.arrayContaining([
      ["unknown-alias", "primary.0"],
      ["unknown-alias", "stages.1"],
      ["unknown-media", "media.1"],
      ["coverage-evidence", "coverage.0"],
      ["coverage-evidence", "coverage.1"],
      ["unknown-requirement", "coverage.2.requirement"],
      ["unknown-requirement", "coverage.3.requirement"],
    ]),
  );
  // Free text never enters the plan, even in the new fields.
  expect(explain(plan({ pattern: "a stunning landing page" }), v2)[0]?.kind).toBe("schema");
  expect(explain(plan({ media: ["https://evil.example/x.png"] }), v2)[0]?.kind).toBe("schema");
  // Repair feedback stays fixed sentences without offending values.
  const feedback = repairFeedback(explain(bad, v2)).join(" ");
  expect(feedback).not.toMatch(/e9|e7|m4|r5/);
});

test("the planning prompt supplies requirement ids from the user's objective only", () => {
  const { messages } = prompt("Learn how it works: its stages, and why it matters", {
    aliases: new Map(),
    evidence: 2,
    media: [],
    content: "{}",
  });
  expect(JSON.parse(messages[1]?.content ?? "{}").requirements).toEqual([
    { id: "r1", text: "Learn how it works" },
    { id: "r2", text: "its stages" },
    { id: "r3", text: "why it matters" },
  ]);
  expect(messages[0]?.content).toContain("coverage");
});
