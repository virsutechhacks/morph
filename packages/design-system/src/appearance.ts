import { contrastRatio } from "./contrast.js";
import { darkColors, lightColors, shellColors } from "./tokens.js";

/*
 * Space appearance (P14E). A space's palette tints only the trusted browser chrome around the
 * content canvas. Every colour is computed from token values and every foreground is pushed until
 * it meets WCAG contrast against the surfaces it sits on, at any intensity and for custom colours.
 */
export type Scheme = "light" | "dark";
export type PaletteName = "mist" | "lavender" | "sage" | "ocean" | "sand" | "rose" | "graphite";
export interface PaletteDefinition {
  label: string;
  /** Chrome tint, and the second stop of the optional gradient, per scheme. */
  tint: Record<Scheme, string>;
  tint2: Record<Scheme, string>;
  /** The space accent (selection marks, the Morph indicator) per scheme. */
  accent: Record<Scheme, string>;
}

export const palettes: Record<PaletteName, PaletteDefinition> = {
  mist: {
    label: "Mist",
    tint: { light: "#C9D6E3", dark: "#3A4A5A" },
    tint2: { light: "#D8D2E6", dark: "#44405A" },
    accent: { light: "#3D6189", dark: "#9EC1E6" },
  },
  lavender: {
    label: "Lavender",
    tint: { light: "#D6CCF0", dark: "#463C66" },
    tint2: { light: "#F0CFE0", dark: "#5A3A50" },
    accent: { light: "#6247B3", dark: "#BBA9F5" },
  },
  sage: {
    label: "Sage",
    tint: { light: "#CADDC8", dark: "#34503A" },
    tint2: { light: "#E3E0C0", dark: "#4E4C30" },
    accent: { light: "#3F7349", dark: "#9BD2A6" },
  },
  ocean: {
    label: "Ocean",
    tint: { light: "#C3DDEA", dark: "#2A4F60" },
    tint2: { light: "#C9E8DA", dark: "#2C5648" },
    accent: { light: "#176F8E", dark: "#7FCBE6" },
  },
  sand: {
    label: "Sand",
    tint: { light: "#E8DAC0", dark: "#5A4B30" },
    tint2: { light: "#F0D0BC", dark: "#5E4032" },
    accent: { light: "#85622A", dark: "#E0BE7E" },
  },
  rose: {
    label: "Rose",
    tint: { light: "#EECDD3", dark: "#5C3640" },
    tint2: { light: "#EAD3EC", dark: "#553A58" },
    accent: { light: "#A3405A", dark: "#F0A3B4" },
  },
  graphite: {
    label: "Graphite",
    tint: { light: "#D4D4D2", dark: "#3A3A3A" },
    tint2: { light: "#DCDCE2", dark: "#42424A" },
    accent: { light: "#3A3A3A", dark: "#D6D6D6" },
  },
};
export const paletteNames = Object.keys(palettes) as PaletteName[];

export interface AppearanceInput {
  palette: PaletteName | "custom";
  custom: string | null;
  gradient: boolean;
  intensity: number;
}
export interface ChromeColors {
  chrome: string;
  /** Equal to `chrome` unless the gradient is on. */
  chrome2: string;
  hover: string;
  pressed: string;
  /** The raised surface of the selected tab and favourite tiles. */
  selected: string;
  separator: string;
  label: string;
  labelSecondary: string;
  accent: string;
  accentForeground: string;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const hex = (c: number[]) =>
  `#${c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;
/** Linear sRGB-space blend: t of `a` over `b`. */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex(x.map((v, i) => v * t + (y[i] ?? 0) * (1 - t)));
}
/** Moves `fg` toward black or white until it reaches `min` against every background. */
export function ensureContrast(fg: string, backgrounds: string[], min: number, scheme: Scheme) {
  const target = scheme === "light" ? "#000000" : "#FFFFFF";
  let color = fg;
  for (let step = 0; step <= 20; step++) {
    if (backgrounds.every((bg) => contrastRatio(color, bg) >= min)) return color;
    color = mix(target, fg, step / 20);
  }
  return target;
}
function rotateHue(color: string, degrees: number) {
  const [r = 0, g = 0, b = 0] = rgb(color).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return color;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + degrees + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return hex([r1, g1, b1].map((v) => (v + m) * 255));
}

function definition(input: AppearanceInput): PaletteDefinition {
  if (input.palette !== "custom") return palettes[input.palette];
  const color = /^#[0-9a-fA-F]{6}$/.test(input.custom ?? "") ? (input.custom as string) : "#808080";
  const neutral = { light: shellColors.light.chrome, dark: shellColors.dark.chrome };
  return {
    label: "Custom",
    tint: { light: mix(color, "#FFFFFF", 0.45), dark: mix(color, neutral.dark, 0.45) },
    tint2: {
      light: mix(rotateHue(color, 32), "#FFFFFF", 0.4),
      dark: mix(rotateHue(color, 32), neutral.dark, 0.4),
    },
    accent: { light: color, dark: color },
  };
}

/**
 * The chrome colours for one space in one scheme. Text labels keep at least 4.5:1 (secondary)
 * and 7:1 (primary) on both gradient stops; the accent keeps 3:1 against the content canvas
 * (a non-text indicator) and its foreground 4.5:1.
 */
export function spaceChrome(input: AppearanceInput, scheme: Scheme): ChromeColors {
  const base = shellColors[scheme];
  const def = definition(input);
  const focus = (scheme === "light" ? lightColors : darkColors)["focus-ring"];
  const extreme = scheme === "light" ? "#000000" : "#FFFFFF";
  // A tint never costs legibility: it is reduced until the strongest label can still reach 7:1
  // and the focus indicator 3:1 on both stops (only extreme custom colours ever need this).
  let k = Math.min(1, Math.max(0, input.intensity / 100)) * (scheme === "light" ? 0.85 : 0.7);
  let chrome = mix(def.tint[scheme], base.chrome, k);
  let chrome2 = input.gradient ? mix(def.tint2[scheme], base.chrome, k) : chrome;
  const legible = (c: string) =>
    contrastRatio(extreme, c) >= 8 &&
    contrastRatio(focus, c) >= 3 &&
    contrastRatio(base.label, c) >= 4.5;
  while (k > 0.001 && !(legible(chrome) && legible(chrome2))) {
    k *= 0.85;
    chrome = mix(def.tint[scheme], base.chrome, k);
    chrome2 = input.gradient ? mix(def.tint2[scheme], base.chrome, k) : chrome;
  }
  const surfaces = [chrome, chrome2];
  const label = ensureContrast(base.label, surfaces, 7, scheme);
  const labelSecondary = ensureContrast(base["label-secondary"], surfaces, 4.5, scheme);
  const ink = scheme === "light" ? "#000000" : "#FFFFFF";
  const accent = ensureContrast(def.accent[scheme], [base.canvas, chrome], 3, scheme);
  const accentForeground =
    contrastRatio("#FFFFFF", accent) >= contrastRatio("#111111", accent) ? "#FFFFFF" : "#111111";
  return {
    chrome,
    chrome2,
    hover: mix(ink, chrome, scheme === "light" ? 0.06 : 0.08),
    pressed: mix(ink, chrome, scheme === "light" ? 0.1 : 0.13),
    selected: scheme === "light" ? mix("#FFFFFF", chrome, 0.82) : mix("#FFFFFF", chrome, 0.1),
    separator: mix(ink, chrome, scheme === "light" ? 0.1 : 0.14),
    label,
    labelSecondary,
    accent,
    accentForeground,
  };
}

/** CSS custom properties applied on the shell root for the active space. */
export function chromeVariables(colors: ChromeColors): Record<string, string> {
  return {
    "--shell-chrome": colors.chrome,
    "--shell-chrome-2": colors.chrome2,
    "--shell-hover": colors.hover,
    "--shell-pressed": colors.pressed,
    "--shell-selected": colors.selected,
    "--shell-separator": colors.separator,
    "--shell-label": colors.label,
    "--shell-label-secondary": colors.labelSecondary,
    "--space-accent": colors.accent,
    "--space-accent-foreground": colors.accentForeground,
  };
}
