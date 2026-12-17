import type { IpcMainInvokeEvent } from "electron";
import { APP_ORIGIN, devServerUrl } from "./paths.js";

/** Origins allowed to use the privileged bridge: the app protocol, or the dev server in development. */
export function trustedOrigins(): Set<string> {
  const origins = new Set([APP_ORIGIN]);
  const dev = devServerUrl();
  if (dev) origins.add(dev);
  return origins;
}

export function isTrustedUrl(rawUrl: string): boolean {
  try {
    return trustedOrigins().has(new URL(rawUrl).origin);
  } catch {
    return false;
  }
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
