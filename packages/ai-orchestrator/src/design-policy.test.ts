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
    expect(Buffer.byteLength(prompt)).toBeLessThan(28500);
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
