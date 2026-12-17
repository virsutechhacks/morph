import type { IpcMainInvokeEvent } from "electron";
import { APP_ORIGIN, devServerUrl } from "./paths.js";

/** Origins allowed to use the privileged bridge: the app protocol, or the dev server in development. */
export function trustedOrigins(): Set<string> {
  const origins = new Set([APP_ORIGIN]);
  const dev = devServerUrl();
  if (dev) origins.add(dev);
  return origins;
}

/**
 * Serialized scheme://host[:port]. WHATWG `URL.origin` is "null" for custom schemes such as
 * morph-app:, so origins are compared on protocol and host explicitly.
 */
export function urlOrigin(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    return url.host ? `${url.protocol}//${url.host}` : null;
  } catch {
    return null;
  }
}

export function isTrustedUrl(rawUrl: string): boolean {
  const origin = urlOrigin(rawUrl);
  return origin !== null && trustedOrigins().has(origin);
}

/** Sender validation (AD-10): main frame of a trusted window at a trusted origin. */
export function isTrustedSender(
  event: IpcMainInvokeEvent,
  trustedWebContentsIds: ReadonlySet<number>,
): boolean {
  const frame = event.senderFrame;
  if (!frame || frame.parent !== null) return false;
  if (!trustedWebContentsIds.has(event.sender.id)) return false;
  return isTrustedUrl(frame.url);
}
