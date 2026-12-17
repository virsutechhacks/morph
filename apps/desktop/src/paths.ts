import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "electron";

const here = dirname(fileURLToPath(import.meta.url));

export const APP_SCHEME = "morph-app";
export const APP_HOST = "ui";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

/** Next dev server on controlled loopback, development only (never in packaged builds). */
export function devServerUrl(): string | null {
  const url = process.env.MORPH_DEV_SERVER_URL;
  if (app.isPackaged || !url) return null;
  const parsed = new URL(url);
  if (parsed.hostname !== "127.0.0.1" || parsed.protocol !== "http:") {
    throw new Error("MORPH_DEV_SERVER_URL must be http://127.0.0.1:<port>");
  }
  return parsed.origin;
}

/** Root of the static Next export served through the app protocol. */
export function uiRoot(): string {
  return app.isPackaged ? join(process.resourcesPath, "ui") : resolve(here, "../../browser-ui/out");
}

export const preloadPath = (): string => join(here, "preload.cjs");

/** Development-only backend env file (git-ignored); never read in packaged builds. */
export const devApiEnvFile = (): string | undefined =>
  app.isPackaged ? undefined : resolve(here, "../../api/.env.local");
