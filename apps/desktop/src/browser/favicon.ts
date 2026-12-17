import { MAX_FAVICON_LENGTH } from "@morph/contracts";
import { nativeImage, type Session } from "electron";
import { decodeIco, isIco } from "./ico.js";

const MAX_BYTES = 256 * 1024;
const MAX_SVG_BYTES = 48 * 1024;

/**
 * Fetches a page's favicon through the page's own browsing session and normalizes it into a
 * small data URL, so the trusted UI never requests remote images (its CSP forbids them).
 */
export async function loadFavicon(ses: Session, candidates: string[]): Promise<string | null> {
  for (const candidate of candidates.slice(0, 3)) {
    try {
      const icon = candidate.startsWith("data:image/")
        ? fromImage(nativeImage.createFromDataURL(candidate))
        : await fetchIcon(ses, candidate);
      if (icon) return icon;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

async function fetchIcon(ses: Session, url: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  const response = await ses.fetch(url, { signal: AbortSignal.timeout(5000), redirect: "follow" });
  if (!response.ok) return null;
  const type = response.headers.get("content-type") ?? "";
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
  if (type.includes("svg") || /\.svg(?:$|\?)/i.test(url)) {
    return bytes.length <= MAX_SVG_BYTES
      ? `data:image/svg+xml;base64,${bytes.toString("base64")}`
      : null;
  }
  if (isIco(bytes)) {
    const icon = decodeIco(bytes);
    if (!icon) return null;
    return fromImage(
      icon.kind === "png"
        ? nativeImage.createFromBuffer(icon.data)
        : nativeImage.createFromBitmap(icon.bgra, { width: icon.width, height: icon.height }),
    );
  }
  return fromImage(nativeImage.createFromBuffer(bytes));
}

function fromImage(image: Electron.NativeImage): string | null {
  if (image.isEmpty()) return null;
  const url = image.resize({ width: 32, height: 32, quality: "good" }).toDataURL();
  return url.startsWith("data:image/png;base64,") && url.length <= MAX_FAVICON_LENGTH ? url : null;
}
