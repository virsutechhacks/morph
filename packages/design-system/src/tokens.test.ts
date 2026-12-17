import { describe, expect, test } from "vitest";
import { contrastRatio } from "./contrast.js";
import { type ColorScheme, type ColorToken, darkColors, lightColors } from "./tokens.js";

const chrome: ColorToken[] = ["window", "sidebar", "elevated", "hover", "selected"];
const all: ColorToken[] = ["canvas", ...chrome];
const rules: Array<[ColorToken, ColorToken[], number]> = [
  ["text-primary", all, 4.5],
  ["text-secondary", ["canvas"], 4.5],
  ["text-secondary-chrome", all, 4.5],
  ["accent", all, 4.5],
  ["focus-ring", all, 3],
  ["success", all, 4.5],
  ["warning", all, 4.5],
  ["error", all, 4.5],
  ["info", all, 4.5],
];

describe.each([
  ["light", lightColors],
  ["dark", darkColors],
] as Array<[string, ColorScheme]>)("%s theme contrast (WCAG AA)", (_name, scheme) => {
  test.each(rules)("%s meets its minimum on its surfaces", (fg, surfaces, min) => {
    for (const surface of surfaces) {
      expect(
        contrastRatio(scheme[fg], scheme[surface]),
        `${fg} on ${surface}`,
      ).toBeGreaterThanOrEqual(min);
    }
  });
  test("accent-foreground on accent", () => {
    expect(contrastRatio(scheme["accent-foreground"], scheme.accent)).toBeGreaterThanOrEqual(4.5);
  });
});

test("approved light text-secondary is below AA on the sidebar (why the derived token exists)", () => {
  expect(contrastRatio(lightColors["text-secondary"], lightColors.sidebar)).toBeLessThan(4.5);
});
