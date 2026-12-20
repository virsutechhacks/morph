import type { MediaAsset } from "@morph/contracts";
import { describe, expect, test } from "vitest";
import {
  type FetchedResponse,
  type MediaPorts,
  MediaResolver,
  mediaLimits,
  retrieveImage,
  sniff,
} from "./media.js";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");

function body(bytes: Uint8Array, chunks = 1): ReadableStream<Uint8Array> {
  const size = Math.ceil(bytes.length / chunks);
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
}
function response(
  status: number,
  headers: Record<string, string>,
  bytes: Uint8Array | null = null,
): FetchedResponse {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    headers: { get: (n) => lower[n.toLowerCase()] ?? null },
    body: bytes ? body(bytes) : null,
  };
}
type Route = (url: string) => FetchedResponse;
function ports(route: Route, options: Partial<MediaPorts> = {}) {
  const fetched: string[] = [];
  const port: MediaPorts = {
    fetch: async (url) => {
      fetched.push(url);
      return route(url);
    },
    lookup: async (host) => (host.endsWith(".internal") ? ["10.0.0.7"] : ["93.184.216.34"]),
    decode: () => ({
      width: 3200,
      height: 1600,
      encode: (format, side) => ({
        dataUrl: `data:image/${format};base64,AAAA`,
        width: side,
        height: side / 2,
      }),
    }),
    ...options,
  };
  return { port, fetched };
}
const png = () => response(200, { "content-type": "image/png" }, PNG);
const signal = () => AbortSignal.timeout(2000);
const refused = async (src: string, route: Route, options: Partial<MediaPorts> = {}) =>
  retrieveImage(src, ports(route, options).port, signal()).then(
    () => "ready",
    (error: Error) => error.message,
  );

describe("media retrieval policy", () => {
  test("sniffs raster signatures and refuses SVG and HTML bytes", () => {
    expect(sniff(PNG)).toBe("png");
    expect(sniff(JPEG)).toBe("jpeg");
    expect(sniff(SVG)).toBeNull();
    expect(sniff(HTML)).toBeNull();
  });
  test("a public https image is re-encoded within the output size", async () => {
    const { port, fetched } = ports(png);
    const image = await retrieveImage("https://upload.example.org/a.png", port, signal());
    expect(image).toEqual({ dataUrl: "data:image/png;base64,AAAA", width: 1600, height: 800 });
    expect(fetched).toEqual(["https://upload.example.org/a.png"]);
  });
  test.each([
    ["http://upload.example.org/a.png", "blocked"],
    ["https://localhost/a.png", "blocked"],
    ["https://127.0.0.1/a.png", "blocked"],
    ["https://10.1.2.3/a.png", "blocked"],
    ["https://[::1]/a.png", "blocked"],
    ["https://user:secret@upload.example.org/a.png", "blocked"],
    ["https://media.internal/a.png", "blocked"],
    ["file:///etc/passwd", "blocked"],
    ["data:image/png;base64,AAAA", "blocked"],
  ])("refuses unsafe destination %s", async (src, reason) => {
    const { port, fetched } = ports(png);
    await expect(retrieveImage(src, port, signal())).rejects.toThrow(reason);
    expect(fetched).toEqual([]);
  });
  test("every redirect hop is re-validated and the chain is bounded", async () => {
    expect(
      await refused("https://upload.example.org/a.png", (url) =>
        url.includes("a.png") ? response(302, { location: "https://10.0.0.1/x.png" }) : png(),
      ),
    ).toBe("blocked");
    expect(
      await refused("https://upload.example.org/a.png", (url) =>
        url.includes("a.png")
          ? response(302, { location: "http://upload.example.org/b.png" })
          : png(),
      ),
    ).toBe("blocked");
    expect(
      await refused("https://upload.example.org/a.png", () =>
        response(301, { location: "/loop.png" }),
      ),
    ).toBe("blocked");
    const followed = ports((url) =>
      url.endsWith("a.png") ? response(302, { location: "/b.png" }) : png(),
    );
    await retrieveImage("https://upload.example.org/a.png", followed.port, signal());
    expect(followed.fetched).toEqual([
      "https://upload.example.org/a.png",
      "https://upload.example.org/b.png",
    ]);
  });
  test("a response from a private peer is refused (DNS rebinding)", async () => {
    expect(
      await refused("https://upload.example.org/a.png", png, { peer: () => "192.168.1.4" }),
    ).toBe("blocked");
  });
  test.each([
    [response(200, { "content-type": "image/svg+xml" }, SVG), "type"],
    [response(200, { "content-type": "text/html" }, HTML), "type"],
    [response(200, { "content-type": "image/png" }, HTML), "type"],
    [response(200, { "content-type": "image/jpeg" }, PNG), "type"],
    [response(200, {}, PNG), "type"],
    [response(404, { "content-type": "image/png" }, PNG), "status"],
    [
      response(
        200,
        { "content-type": "image/png", "content-length": String(mediaLimits.maxBytes + 1) },
        PNG,
      ),
      "size",
    ],
  ])("refuses unsupported or failed responses (%#)", async (result, reason) => {
    expect(await refused("https://upload.example.org/a.png", () => result)).toBe(reason);
  });
  test("streams are cut off at the byte limit even without a declared length", async () => {
    const big = new Uint8Array(mediaLimits.maxBytes + 10);
    big.set(PNG);
    const result = () => ({
      status: 200,
      headers: { get: (n: string) => (n === "content-type" ? "image/png" : null) },
      body: body(big, 64),
    });
    expect(await refused("https://upload.example.org/a.png", result)).toBe("size");
  });
  test("undecodable and oversized images are refused", async () => {
    expect(await refused("https://upload.example.org/a.png", png, { decode: () => null })).toBe(
      "decode",
    );
    expect(
      await refused("https://upload.example.org/a.png", png, {
        decode: () => ({
          width: 20_000,
          height: 20_000,
          encode: () => ({ dataUrl: "data:image/png;base64,AAAA", width: 1, height: 1 }),
        }),
      }),
    ).toBe("size");
  });
});

describe("media resolver", () => {
  const asset = (id: string, src: string): MediaAsset => ({
    id,
    alias: "e3",
    index: 2,
    ofRecord: false,
    headings: [],
    media: {
      src,
      width: 300,
      height: 200,
      naturalWidth: 600,
      naturalHeight: 400,
      alt: null,
      caption: null,
      href: null,
      credit: null,
    },
  });
  test("caches per snapshot, reports honest failures and forgets a snapshot", async () => {
    const { port, fetched } = ports(png);
    const resolver = new MediaResolver(port);
    const a = asset("m1", "https://upload.example.org/a.png");
    expect((await resolver.resolve("snap-1", a)).status).toBe("ready");
    expect((await resolver.resolve("snap-1", a)).status).toBe("ready");
    expect(fetched).toHaveLength(1);
    // Another snapshot never reuses the first one's result.
    await resolver.resolve("snap-2", a);
    expect(fetched).toHaveLength(2);
    resolver.forget("snap-1");
    await resolver.resolve("snap-1", a);
    expect(fetched).toHaveLength(3);
    expect(
      await resolver.resolve("snap-1", asset("m2", "http://upload.example.org/b.png")),
    ).toEqual({
      status: "unavailable",
      asset: "m2",
      reason: "blocked",
    });
  });
  test("transient failures are retried on the next request; policy refusals stay cached", async () => {
    let online = false;
    const { port, fetched } = ports((url) => {
      if (!online) throw new Error("offline");
      return png();
    });
    const resolver = new MediaResolver(port);
    const a = asset("m1", "https://upload.example.org/a.png");
    expect((await resolver.resolve("s", a)).status).toBe("unavailable");
    await Promise.resolve();
    online = true;
    expect((await resolver.resolve("s", a)).status).toBe("ready");
    expect(fetched).toHaveLength(2);
    const blocked = asset("m2", "http://upload.example.org/b.png");
    expect(await resolver.resolve("s", blocked)).toMatchObject({ reason: "blocked" });
    expect(await resolver.resolve("s", blocked)).toMatchObject({ reason: "blocked" });
    expect(fetched).toHaveLength(2);
  });
  test("network failures become an unavailable result, never an exception", async () => {
    const resolver = new MediaResolver(
      ports(() => {
        throw new Error("offline");
      }).port,
    );
    expect(await resolver.resolve("s", asset("m1", "https://upload.example.org/a.png"))).toEqual({
      status: "unavailable",
      asset: "m1",
      reason: "network",
    });
  });
});
