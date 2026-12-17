import { app, type Session, session } from "electron";

/** Persistent Chromium partition for ordinary website tabs, separate from the trusted UI session. */
export const BROWSING_PARTITION = "persist:morph-browsing";

/**
 * Permissions a website may use without a prompt. Everything else (camera, microphone,
 * geolocation, notifications, MIDI, HID/USB/serial, screen capture ...) is denied until a
 * permission-prompt UI is separately authorized.
 */
const ALLOWED_PERMISSIONS = new Set(["fullscreen", "clipboard-sanitized-write", "pointerLock"]);

export function browsingSession(): Session {
  return session.fromPartition(BROWSING_PARTITION);
}

export function configureBrowsingSession(
  onBlockedDownload: (webContentsId: number) => void,
): Session {
  const ses = browsingSession();
  ses.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(ALLOWED_PERMISSIONS.has(permission)),
  );
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, callback) => callback({}));
  ses.on("will-download", (event, _item, webContents) => {
    event.preventDefault();
    onBlockedDownload(webContents.id);
  });
  // Present as the embedded Chromium; product tokens of the shell are not a site's concern.
  ses.setUserAgent(
    app.userAgentFallback
      .replace(/\sElectron\/\S+/, "")
      .replace(/\s(?:MORPH|morph|@morph\/desktop)\/\S+/g, ""),
  );
  return ses;
}
