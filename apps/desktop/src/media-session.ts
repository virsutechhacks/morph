import { lookup } from "node:dns/promises";
import { nativeImage, net, session } from "electron";
import { type FetchedResponse, MEDIA_PARTITION, type MediaPorts } from "./media.js";

/**
 * Electron ports for the media resolver: a dedicated, non-persistent session that never shares
 * the browsing partition's cookies or cache, strips identifying and credential headers, records
 * the peer address of each response, and decodes with nativeImage.
 */
export function electronMediaPorts(userAgent: string): MediaPorts {
  const ses = session.fromPartition(MEDIA_PARTITION, { cache: false });
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setUserAgent(userAgent);
  const peers = new Map<string, string>();
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    for (const name of Object.keys(headers))
      if (/^(?:cookie|authorization|proxy-authorization|referer|origin)$/i.test(name))
        delete headers[name];
    callback({ requestHeaders: headers });
  });
  ses.webRequest.onHeadersReceived((details, callback) => {
    // Never accept cookies, even transiently, in the media partition.
    const headers = { ...details.responseHeaders };
    for (const name of Object.keys(headers)) if (/^set-cookie$/i.test(name)) delete headers[name];
    callback({ responseHeaders: headers });
  });
  ses.webRequest.onResponseStarted((details) => {
    const ip = (details as { ip?: string }).ip;
    if (ip) {
      peers.set(details.url, ip);
      if (peers.size > 256) peers.delete(peers.keys().next().value as string);
    }
  });
  return {
    /**
     * One request with no credentials and no automatic redirect. `session.fetch` with
     * `redirect: "manual"` fails outright on a 3xx (P14F), so this uses `net.request`, whose
     * redirect event reports the target: the request is aborted there and the 3xx is returned,
     * and the resolver re-validates the next hop before anything is fetched from it.
     */
    fetch(url, signal) {
      return new Promise<FetchedResponse>((resolve, reject) => {
        const request = net.request({
          url,
          session: ses,
          redirect: "manual",
          credentials: "omit",
          useSessionCookies: false,
          cache: "no-store",
          referrerPolicy: "no-referrer",
        });
        // Only formats nativeImage decodes. Servers that negotiate (for example to WebP) then
        // return PNG or JPEG instead of bytes that would be refused as undecodable.
        request.setHeader("Accept", "image/png,image/jpeg;q=0.9,image/gif;q=0.8");
        const abort = () => {
          request.abort();
          reject(signal.reason ?? new Error("aborted"));
        };
        if (signal.aborted) return abort();
        signal.addEventListener("abort", abort, { once: true });
        const headersOf = (raw: Record<string, string | string[]>) => {
          const lower = new Map(
            Object.entries(raw).map(([k, v]) => [
              k.toLowerCase(),
              Array.isArray(v) ? v.join(", ") : v,
            ]),
          );
          return { get: (name: string) => lower.get(name.toLowerCase()) ?? null };
        };
        request.on("redirect", (status, _method, location, headers) => {
          request.abort();
          signal.removeEventListener("abort", abort);
          resolve({
            status,
            headers: headersOf({ ...headers, location }),
            body: null,
          });
        });
        request.on("response", (response) => {
          signal.removeEventListener("abort", abort);
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              response.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
              response.on("end", () => controller.close());
              response.on("error", (error: Error) => controller.error(error));
            },
            cancel() {
              request.abort();
            },
          });
          resolve({ status: response.statusCode, headers: headersOf(response.headers), body });
        });
        request.on("error", (error) => {
          signal.removeEventListener("abort", abort);
          reject(error);
        });
        request.end();
      });
    },
    lookup: async (host) =>
      (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address),
    peer: (url) => peers.get(url),
    decode(bytes) {
      const image = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (image.isEmpty()) return null;
      const { width, height } = image.getSize();
      return {
        width,
        height,
        encode(format, side) {
          const scale = Math.min(1, side / Math.max(width, height));
          const out =
            scale < 1
              ? image.resize({
                  width: Math.max(1, Math.round(width * scale)),
                  height: Math.max(1, Math.round(height * scale)),
                  quality: "best",
                })
              : image;
          const size = out.getSize();
          const data = format === "jpeg" ? out.toJPEG(86) : out.toPNG();
          return {
            dataUrl: `data:image/${format};base64,${data.toString("base64")}`,
            width: size.width,
            height: size.height,
          };
        },
      };
    },
  };
}
