import { describe, expect, test } from "vitest";
import {
  type AppearanceInput,
  chromeVariables,
  mix,
  type PaletteName,
  paletteNames,
  type Scheme,
  spaceChrome,
} from "./appearance.js";
import { contrastRatio } from "./contrast.js";
import { darkColors, lightColors, shellColors } from "./tokens.js";

const schemes: Scheme[] = ["light", "dark"];
const focus = { light: lightColors["focus-ring"], dark: darkColors["focus-ring"] };
const check = (input: AppearanceInput, scheme: Scheme) => {
  const c = spaceChrome(input, scheme);
  const where = `${input.palette}${input.custom ?? ""} ${scheme} ${input.intensity}${input.gradient ? " gradient" : ""}`;
  for (const surface of [c.chrome, c.chrome2]) {
    expect(contrastRatio(c.label, surface), `label ${where}`).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(c.labelSecondary, surface), `secondary ${where}`).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(focus[scheme], surface), `focus ${where}`).toBeGreaterThanOrEqual(3);
  }
  // Selected rows and hover keep primary labels readable too.
  for (const surface of [c.selected, c.hover, c.pressed])
    expect(contrastRatio(c.label, surface), `label on state ${where}`).toBeGreaterThanOrEqual(4.5);
  expect(
    contrastRatio(c.accent, shellColors[scheme].canvas),
    `accent ${where}`,
  ).toBeGreaterThanOrEqual(3);
  expect(contrastRatio(c.accentForeground, c.accent), `on accent ${where}`).toBeGreaterThanOrEqual(
    4.5,
  );
  return c;
};

describe.each(schemes)("%s chrome", (scheme) => {
  test.each(paletteNames)(
    "palette %s keeps contrast at every intensity, solid and gradient",
    (p) => {
      for (const intensity of [0, 25, 55, 80, 100])
        for (const gradient of [false, true])
          check({ palette: p as PaletteName, custom: null, gradient, intensity }, scheme);
    },
  );
  test.each(["#000000", "#FFFFFF", "#FF0000", "#FFFF00", "#00FF00", "#0000FF", "#7B2FBE"])(
    "custom colour %s is made accessible",
    (custom) => {
      for (const intensity of [0, 55, 100])
        check({ palette: "custom", custom, gradient: true, intensity }, scheme);
    },
  );
});

test("intensity 0 is the neutral chrome and the gradient is off unless chosen", () => {
  for (const scheme of schemes) {
    const neutral = spaceChrome(
      { palette: "ocean", custom: null, gradient: true, intensity: 0 },
      scheme,
    );
    expect(neutral.chrome).toBe(shellColors[scheme].chrome.toUpperCase());
    const solid = spaceChrome(
      { palette: "ocean", custom: null, gradient: false, intensity: 70 },
      scheme,
    );
    expect(solid.chrome2).toBe(solid.chrome);
  }
});

test("palettes are distinguishable from each other in both schemes", () => {
  for (const scheme of schemes) {
    const chromes = paletteNames.map(
      (p) =>
        spaceChrome({ palette: p, custom: null, gradient: false, intensity: 55 }, scheme).chrome,
    );
    expect(new Set(chromes).size).toBe(paletteNames.length);
  }
});

test("chrome variables expose only colour values", () => {
  const vars = chromeVariables(
    spaceChrome({ palette: "sage", custom: null, gradient: false, intensity: 55 }, "light"),
  );
  for (const value of Object.values(vars)) expect(value).toMatch(/^#[0-9A-F]{6}$/);
  expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
});
