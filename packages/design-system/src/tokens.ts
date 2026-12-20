/**
 * MORPH design tokens: single source of truth (DESIGN.md, AD-30).
 * Values marked "derived" were added for WCAG AA and await architect confirmation.
 */
export const colorTokenNames = [
  "window",
  "sidebar",
  "canvas",
  "elevated",
  "border",
  "text-primary",
  "text-secondary",
  "text-secondary-chrome",
  "accent",
  "accent-foreground",
  "hover",
  "selected",
  "disabled-foreground",
  "focus-ring",
  "success",
  "warning",
  "error",
  "info",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "chart-6",
] as const;
export type ColorToken = (typeof colorTokenNames)[number];
export type ColorScheme = Record<ColorToken, `#${string}`>;

export const lightColors: ColorScheme = {
  window: "#F2F2F0",
  sidebar: "#EAEAE8",
  canvas: "#FFFFFF",
  elevated: "#F7F7F6",
  border: "#DEDEDC",
  "text-primary": "#171717",
  "text-secondary": "#737373",
  "text-secondary-chrome": "#616161", // derived: approved #737373 is 3.94:1 on sidebar
  accent: "#262626",
  "accent-foreground": "#FFFFFF",
  hover: "#E4E4E2",
  selected: "#DDDDDB",
  "disabled-foreground": "#A3A3A1",
  "focus-ring": "#2563EB",
  success: "#127035", // derived for AA on chrome surfaces
  warning: "#9E4907", // derived for AA on chrome surfaces
  error: "#B91C1C",
  info: "#1D4ED8",
  "chart-1": "#262626",
  "chart-2": "#3B6EA8",
  "chart-3": "#2F7D6D",
  "chart-4": "#A86A1F",
  "chart-5": "#A8475A",
  "chart-6": "#6B5CA5",
};

export const darkColors: ColorScheme = {
  window: "#151515",
  sidebar: "#1B1B1B",
  canvas: "#202020",
  elevated: "#292929",
  border: "#343434",
  "text-primary": "#F5F5F5",
  "text-secondary": "#A3A3A3",
  "text-secondary-chrome": "#A3A3A3",
  accent: "#E5E5E5",
  "accent-foreground": "#151515",
  hover: "#252525",
  selected: "#2F2F2F",
  "disabled-foreground": "#6B6B6B",
  "focus-ring": "#60A5FA",
  success: "#4ADE80",
  warning: "#FBBF24",
  error: "#F87171",
  info: "#93C5FD",
  "chart-1": "#E5E5E5",
  "chart-2": "#7FA8D8",
  "chart-3": "#6BB8A6",
  "chart-4": "#D9A35C",
  "chart-5": "#D98496",
  "chart-6": "#A79AE0",
};

/**
 * Browser-shell surfaces (P14E). Neutral values; a space appearance tints them at runtime
 * (appearance.ts). `canvas` is the content background the chrome frames.
 */
export const shellColors = {
  light: {
    chrome: "#EDEDEA",
    canvas: "#FFFFFF",
    label: "#1A1A19",
    "label-secondary": "#5C5C58",
    overlay: "#FBFBFA",
    "skeleton-base": "#EDEDEB",
    "skeleton-highlight": "#F7F7F6",
  },
  dark: {
    chrome: "#171717",
    canvas: "#202020",
    label: "#F2F2F0",
    "label-secondary": "#A6A6A2",
    overlay: "#262626",
    "skeleton-base": "#2A2A2A",
    "skeleton-highlight": "#323232",
  },
} as const;

export const fontFamilies = {
  sans: '"Inter Variable", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  mono: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  /** Browser controls use the platform font through the system stack; no font file is shipped. */
  system: '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", sans-serif',
} as const;

/** [font-size px, line-height px, font-weight] */
export const typeScale = {
  meta: [11, 16, 400],
  "meta-strong": [12, 16, 500],
  ui: [13, 18, 400],
  "ui-strong": [13, 18, 500],
  "ui-lg": [14, 20, 400],
  body: [15, 24, 400],
  "heading-sm": [20, 28, 600],
  "heading-md": [24, 32, 600],
  "heading-lg": [32, 40, 600],
} as const satisfies Record<string, readonly [number, number, number]>;

export const spacing = [4, 8, 12, 16, 20, 24, 32, 48] as const;

export const radius = { control: 6, menu: 8, tab: 9, dialog: 12, popover: 12, canvas: 14 } as const;

export const geometry = {
  sidebarWidth: 244,
  sidebarMinWidth: 210,
  sidebarMaxWidth: 320,
  /** Outer spacing between the chrome and the content canvas. */
  canvasInset: 8,
  sidebarAutoCollapseBelow: 900,
  tabRowHeight: 34,
  toolbarHeight: 44,
  borderWidth: 1,
  minWindowWidth: 800,
  minWindowHeight: 560,
} as const;

export const iconSizes = [16, 18, 20] as const;
export type IconSize = (typeof iconSizes)[number];
export const iconStrokeWidth = 1.5;

/** Durations in ms. Reduced motion sets all to 0 (CSS). Never delays navigation. */
export const motion = {
  hover: 120,
  press: 90,
  tabSelect: 160,
  reveal: 150,
  popover: 180,
  sidebar: 220,
  space: 220,
  morph: 240,
  workspace: 280,
  theme: 300,
} as const;
export const easing = {
  standard: "cubic-bezier(0.2, 0, 0, 1)",
  exit: "cubic-bezier(0.4, 0, 1, 1)",
  /** Natural ease-out for entrances and selection movement. */
  out: "cubic-bezier(0.22, 1, 0.36, 1)",
} as const;
