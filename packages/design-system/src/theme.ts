import type { ResolvedThemeName } from "./types.js";

/** Applies a resolved theme to the document root. Theme state is owned by Electron main. */
export function applyResolvedTheme(
  theme: ResolvedThemeName,
  root: HTMLElement = document.documentElement,
): void {
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}
