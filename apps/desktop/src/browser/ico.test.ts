import { describe, expect, it } from "vitest";
import { decodeIco, isIco } from "./ico.js";

/** Builds an ICO container from entries of [width, height, bitCount, payload]. */
function ico(entries: [number, number, number, Buffer][]): Buffer {
  const header = Buffer.alloc(6 + entries.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(([w, h, bpp, data], i) => {
    const at = 6 + i * 16;
    header.writeUInt8(w % 256, at);
    header.writeUInt8(h % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(bpp, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...entries.map((e) => e[3])]);
}

/** A bottom-up BITMAPINFOHEADER DIB with an AND mask. */
function dib(
  w: number,
  h: number,
  bpp: number,
  rows: Buffer[],
  palette: Buffer = Buffer.alloc(0),
  mask?: Buffer[],
): Buffer {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(w, 4);
  header.writeInt32LE(h * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(bpp, 14);
  header.writeUInt32LE(palette.length / 4, 32);
  const stride = Math.ceil((w * bpp) / 32) * 4;
  const maskStride = Math.ceil(w / 32) * 4;
  const pad = (row: Buffer, size: number) => Buffer.concat([row, Buffer.alloc(size - row.length)]);
  const pixels = [...rows].reverse().map((r) => pad(r, stride));
  const masks = (mask ?? rows.map(() => Buffer.alloc(0)))
    .slice()
    .reverse()
    .map((r) => pad(r, maskStride));
  return Buffer.concat([header, palette, ...pixels, ...masks]);
}

describe("decodeIco", () => {
  it("recognizes ICO containers only", () => {
    expect(isIco(Buffer.from([0, 0, 1, 0, 1, 0]))).toBe(true);
    expect(isIco(Buffer.from("<svg></svg>"))).toBe(false);
    expect(decodeIco(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });

  it("returns PNG-encoded entries untouched", () => {
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("rest"),
    ]);
    const decoded = decodeIco(ico([[32, 32, 32, png]]));
    expect(decoded).toEqual({ kind: "png", data: png });
  });

  it("decodes 32-bit BGRA rows top-down with premultiplied alpha", () => {
    // Top row: opaque red, half-transparent white. Bottom row: transparent, opaque blue.
    const rows = [
      Buffer.from([0, 0, 255, 255, 255, 255, 255, 128]),
      Buffer.from([10, 20, 30, 0, 255, 0, 0, 255]),
    ];
    const decoded = decodeIco(ico([[2, 2, 32, dib(2, 2, 32, rows)]]));
    expect(decoded?.kind).toBe("bitmap");
    if (decoded?.kind !== "bitmap") return;
    expect([decoded.width, decoded.height]).toEqual([2, 2]);
    expect([...decoded.bgra]).toEqual([
      0, 0, 255, 255, 128, 128, 128, 128, 0, 0, 0, 0, 255, 0, 0, 255,
    ]);
  });

  it("decodes paletted images and applies the AND mask", () => {
    const palette = Buffer.from([0, 0, 0, 0, 0, 255, 0, 0]); // black, green
    // 1 bpp, 2x1: pixels [green, black]; mask makes the second pixel transparent.
    const decoded = decodeIco(
      ico([
        [2, 1, 1, dib(2, 1, 1, [Buffer.from([0b10000000])], palette, [Buffer.from([0b01000000])])],
      ]),
    );
    if (decoded?.kind !== "bitmap") throw new Error("expected bitmap");
    expect([...decoded.bgra]).toEqual([0, 255, 0, 255, 0, 0, 0, 0]);
  });

  it("prefers the smallest entry at least the requested size", () => {
    const small = dib(1, 1, 32, [Buffer.from([1, 1, 1, 255])]);
    const large = dib(2, 2, 32, [
      Buffer.from([2, 2, 2, 255, 2, 2, 2, 255]),
      Buffer.from([2, 2, 2, 255, 2, 2, 2, 255]),
    ]);
    const decoded = decodeIco(
      ico([
        [1, 1, 32, small],
        [2, 2, 32, large],
      ]),
      2,
    );
    expect(decoded?.kind === "bitmap" && decoded.width).toBe(2);
  });

  it("rejects malformed and oversized input", () => {
    const valid = ico([[1, 1, 32, dib(1, 1, 32, [Buffer.from([1, 2, 3, 255])])]]);
    const badOffset = Buffer.from(valid);
    badOffset.writeUInt32LE(10_000, 6 + 12);
    expect(decodeIco(badOffset)).toBeNull();
    expect(decodeIco(valid.subarray(0, 30))).toBeNull();
    const huge = Buffer.from(valid);
    huge.writeInt32LE(4096, 22 + 4);
    expect(decodeIco(huge)).toBeNull();
    const empty = Buffer.from([0, 0, 1, 0, 0, 0]);
    expect(decodeIco(empty)).toBeNull();
  });
});
