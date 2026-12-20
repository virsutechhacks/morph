import { classifyAddress, isAddressLiteral, urlEligibility } from "@morph/capture-engine";
import type { MediaAsset, MediaFailure, MediaResult } from "@morph/contracts";

/**
 * Source media resolution (P14D, AD-51). Main retrieves one registered image of a pinned
 * snapshot on behalf of the trusted renderer, whose CSP only admits data URLs. It is not a proxy:
 * callers name a registry asset, never an address. Every hop must be public HTTPS on a host that
 * resolves only to public addresses; no cookies, credentials, referrer or authorization travel;
 * redirects are re-validated; only PNG, JPEG, GIF and WebP bytes within limits are decoded, and
 * the result is re-encoded so no original bytes (or embedded payloads) reach the renderer. SVG,
 * HTML and every other type are refused.
 */
export const mediaLimits = {
  maxBytes: 8 * 1024 * 1024,
  maxRedirects: 3,
  timeoutMs: 8000,
  maxSide: 12_000,
  maxPixels: 50_000_000,
  outputSide: 1600,
  maxConcurrent: 3,
  maxCached: 48,
} as const;

export interface FetchedResponse {
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
}
export interface DecodedImage {
  width: number;
  height: number;
  /** Re-encodes within `side` pixels on the longer edge. Returns a data URL. */
  encode(format: "png" | "jpeg", side: number): { dataUrl: string; width: number; height: number };
}
export interface MediaPorts {
  /** One request with no credentials and no automatic redirect. */
  fetch(url: string, signal: AbortSignal): Promise<FetchedResponse>;
  /** Every address the host currently resolves to. */
  lookup(host: string): Promise<string[]>;
  /** The peer address the response actually came from, when the network stack reports it. */
  peer?(url: string): string | undefined;
  decode(bytes: Uint8Array): DecodedImage | null;
}

type Kind = "png" | "jpeg" | "gif" | "webp";
/** Identifies a raster type from its signature. Anything else, including SVG, is refused. */
export function sniff(bytes: Uint8Array): Kind | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return "png";
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "jpeg";
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return "gif";
  if (
    at(0) === 0x52 &&
    at(1) === 0x49 &&
    at(2) === 0x46 &&
    at(3) === 0x46 &&
    at(8) === 0x57 &&
    at(9) === 0x45 &&
    at(10) === 0x42 &&
    at(11) === 0x50
  )
    return "webp";
  return null;
}
const declared: Record<Kind, RegExp> = {
  png: /^image\/(?:png|apng)$/,
  jpeg: /^image\/(?:jpeg|jpg|pjpeg)$/,
  gif: /^image\/gif$/,
  webp: /^image\/webp$/,
};

class Refusal extends Error {
  constructor(readonly reason: MediaFailure) {
    super(reason);
  }
}
const refuse = (reason: MediaFailure): never => {
  throw new Refusal(reason);
};

/** Public HTTPS only, no credentials, no local or private destinations (by name or address). */
async function checkDestination(url: string, ports: MediaPorts) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return refuse("blocked");
  }
  if (parsed.protocol !== "https:" || urlEligibility(url, { allowLoopback: false }).length)
    refuse("blocked");
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const addresses = isAddressLiteral(host) ? [host] : await ports.lookup(host).catch(() => []);
  if (!addresses.length) refuse("network");
  if (addresses.some((address) => classifyAddress(address) !== "public")) refuse("blocked");
  return parsed;
}

async function readBounded(body: ReadableStream<Uint8Array> | null, signal: AbortSignal) {
  if (!body) return refuse("network");
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > mediaLimits.maxBytes) {
        await reader.cancel().catch(() => undefined);
        refuse("size");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Retrieves, validates and re-encodes one image address. */
export async function retrieveImage(
  src: string,
  ports: MediaPorts,
  signal: AbortSignal,
): Promise<{ dataUrl: string; width: number; height: number }> {
  let url = src;
  for (let hop = 0; ; hop++) {
    await checkDestination(url, ports);
    const response = await ports.fetch(url, signal).catch((error: unknown) => {
      if (signal.aborted) refuse("timeout");
      if (error instanceof Refusal) throw error;
      return refuse("network");
    });
    // The peer the bytes came from must also be public (guards DNS rebinding).
    const peer = ports.peer?.(url);
    if (peer && classifyAddress(peer) !== "public") refuse("blocked");
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hop >= mediaLimits.maxRedirects) refuse("blocked");
      url = new URL(location as string, url).href;
      continue;
    }
    if (response.status !== 200) refuse("status");
    const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
    if (!type?.startsWith("image/") || type.includes("svg")) refuse("type");
    const length = Number(response.headers.get("content-length") ?? "0");
    if (length > mediaLimits.maxBytes) refuse("size");
    const bytes = await readBounded(response.body, signal);
    const kind = sniff(bytes);
    if (!kind || !declared[kind].test(type as string)) refuse("type");
    const image = ports.decode(bytes);
    if (!image || !image.width || !image.height) return refuse("decode");
    if (
      image.width > mediaLimits.maxSide ||
      image.height > mediaLimits.maxSide ||
      image.width * image.height > mediaLimits.maxPixels
    )
      refuse("size");
    const encoded = image.encode(
      kind === "jpeg" || kind === "webp" ? "jpeg" : "png",
      mediaLimits.outputSide,
    );
    if (!/^data:image\/(?:png|jpeg);base64,/.test(encoded.dataUrl)) refuse("decode");
    if (encoded.dataUrl.length > 6 * 1024 * 1024) refuse("size");
    return encoded;
  }
}

/** Failures that may succeed on a later attempt; policy refusals are final for a snapshot. */
export const transient: ReadonlySet<MediaFailure> = new Set<MediaFailure>([
  "network",
  "timeout",
  "status",
]);

/**
 * Bounded resolver shared by Morph surfaces: per-snapshot cache, three concurrent retrievals
 * and an eight-second deadline each. Forgetting a snapshot drops its cached images.
 */
export class MediaResolver {
  readonly #cache = new Map<string, Promise<MediaResult>>();
  #active = 0;
  readonly #queue: (() => void)[] = [];
  constructor(private ports: MediaPorts) {}
  async #slot() {
    if (this.#active < mediaLimits.maxConcurrent) {
      this.#active++;
      return;
    }
    await new Promise<void>((resolve) => this.#queue.push(resolve));
    this.#active++;
  }
  #release() {
    this.#active--;
    this.#queue.shift()?.();
  }
  resolve(snapshotId: string, asset: MediaAsset): Promise<MediaResult> {
    const key = `${snapshotId}/${asset.id}`;
    const cached = this.#cache.get(key);
    if (cached) return cached;
    const pending = (async (): Promise<MediaResult> => {
      await this.#slot();
      try {
        const image = await retrieveImage(
          asset.media.src,
          this.ports,
          AbortSignal.timeout(mediaLimits.timeoutMs),
        );
        return { status: "ready", asset: asset.id, ...image };
      } catch (error) {
        return {
          status: "unavailable",
          asset: asset.id,
          reason: error instanceof Refusal ? error.reason : "network",
        };
      } finally {
        this.#release();
      }
    })();
    this.#cache.set(key, pending);
    // Transient failures are not remembered: the next request for the image tries again.
    void pending.then((result) => {
      if (result.status === "unavailable" && transient.has(result.reason))
        if (this.#cache.get(key) === pending) this.#cache.delete(key);
    });
    while (this.#cache.size > mediaLimits.maxCached) {
      const oldest = this.#cache.keys().next().value;
      if (oldest === undefined) break;
      this.#cache.delete(oldest);
    }
    return pending;
  }
  /** Moves resolved images to a newer snapshot of the same document (P14G rebase). */
  carry(from: string, to: string) {
    for (const [key, value] of [...this.#cache]) {
      if (!key.startsWith(`${from}/`)) continue;
      this.#cache.delete(key);
      this.#cache.set(`${to}/${key.slice(from.length + 1)}`, value);
    }
  }
  forget(snapshotId: string) {
    for (const key of [...this.#cache.keys()])
      if (key.startsWith(`${snapshotId}/`)) this.#cache.delete(key);
  }
}

/** Isolated in-memory partition for media: no cookies, cache, storage or permissions. */
export const MEDIA_PARTITION = "morph-media";
