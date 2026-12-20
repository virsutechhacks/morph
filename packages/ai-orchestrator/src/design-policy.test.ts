import { validateProgram } from "@morph/openui-runtime/validate";
import { generateSystemPrompt } from "@openuidev/lang-core";
import { expect, test } from "vitest";
import { fixture } from "../test/fixture.js";
import { designPolicy, designVersion } from "./design-policy.js";
import { promptLibrary } from "./generation.js";

test.each([1, 2])("validate every cloud design example with %i sources", async (n) => {
  const { pack } = await fixture("Orchid flowers", n, "flowers", n === 2 ? 2 : 4, 0, 2);
  for (const collections of [[], [{ alias: "c1", source: 1, available: n === 2 ? 2 : 4 }]]) {
    const options = designPolicy(n, collections.length, false);
    // Every structure's examples validate, whichever the plan selects (P14F).
    for (const hints of [
      { pattern: "collection" },
      { pattern: "issues" },
      { pattern: "research" },
      { pageKind: "code" },
      { pattern: "explainer" },
      { pageKind: "listing" },
      ...["understand", "follow", "compare", "prioritize", "investigate", "plan", "look-up"].map(
        (task) => ({ task }),
      ),
    ]) {
      const fitted = designPolicy(n, collections.length, false, null, hints);
      expect(fitted.examples.length).toBeLessThanOrEqual(n > 1 ? 4 : 3);
      for (const example of fitted.examples)
        expect(
          validateProgram(example, pack.records, true, {
            sources: pack.sources.map((s) => s.key),
            collections,
          }),
          JSON.stringify(hints),
        ).toContain("Stack(");
    }
    const prompt = generateSystemPrompt({
      cloud: true,
      library: promptLibrary(n),
      promptOptions: options,
    });
    expect(prompt).toContain(designVersion);
    // morph-v3 adds the experience components and design-v2 its examples (measured in P14D).
    // P14F corrections add Stat and Ranking to every container signature and the sampling and
    // negation rules: measured 25.9 KB for one source and 27.9 KB for two, with all examples.
    // P14G adds Planner to every container signature (morph-v5): at most 28.9 KB, two sources.
    // P14H adds the Planner's notes and the named-item rule (morph-v6): measured 29,117 bytes.
    expect(Buffer.byteLength(prompt)).toBeLessThan(29200);
    console.info({ sources: n, collections: collections.length, bytes: Buffer.byteLength(prompt) });
    for (const example of options.examples) {
      expect(prompt).toContain(JSON.stringify(example).slice(1, -1));
      expect(
        validateProgram(example, pack.records, true, {
          sources: pack.sources.map((s) => s.key),
          collections,
        }),
      ).toContain("Stack(");
    }
  }
});

test("synthesized text keeps the source language unless translation is requested", () => {
  const rules = designPolicy(1, 0, false).additionalRules.join(" ");
  expect(rules).toContain("in the language of the cited passages");
  expect(rules).toContain("unless the objective explicitly asks for a translation");
});
test("a repair names the broken validation rule with a fixed sentence only", () => {
  const rules = designPolicy(1, 0, true, "number").additionalRules.join(" ");
  expect(rules).toContain("number that its cited ids do not contain");
  expect(designPolicy(1, 0, true, "unknown-category").additionalRules.join(" ")).not.toContain(
    "number that",
  );
  expect(designPolicy(1, 0, false, "number").additionalRules.join(" ")).not.toContain(
    "number that",
  );
});

test("the objective's task chooses the composition on the same page (P14G)", () => {
  const page = { pattern: "explainer", pageKind: "article" };
  const learn = designPolicy(1, 0, false, null, { ...page, task: "understand" });
  const plan = designPolicy(1, 0, false, null, { ...page, task: "plan" });
  expect(learn.examples.join()).toContain("Process(");
  expect(learn.examples.join()).not.toContain("Planner(");
  expect(plan.examples.join()).toContain("Planner(");
  expect(plan.examples.join()).not.toContain('Hero("Orchid Pollination"');
  const rules = plan.additionalRules.join(" ");
  expect(rules).toContain("The task is to plan.");
  expect(rules).toContain("Never state or imply times, durations, distances, opening hours");
  expect(learn.additionalRules.join(" ")).not.toContain("The task is to plan.");
});
