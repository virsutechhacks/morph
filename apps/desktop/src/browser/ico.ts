/**
 * Minimal, bounds-checked ICO decoder for favicons (Electron's nativeImage cannot read ICO).
 * Untrusted bytes are parsed in memory-safe code: PNG entries are returned as-is for the
 * platform PNG decoder; BMP entries (1/4/8/24/32 bpp, uncompressed) are decoded to a
 * premultiplied, top-down BGRA bitmap as nativeImage.createFromBitmap expects.
 */
export type DecodedIcon =
  { kind: "png"; data: Buffer } | { kind: "bitmap"; width: number; height: number; bgra: Buffer };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_ENTRIES = 64;
const MAX_DIMENSION = 256;

interface Entry {
  width: number;
  height: number;
  bitCount: number;
  offset: number;
  size: number;
}

export function isIco(bytes: Buffer): boolean {
  return bytes.length >= 6 && bytes.readUInt16LE(0) === 0 && bytes.readUInt16LE(2) === 1;
}

export function decodeIco(bytes: Buffer, preferredSize = 32): DecodedIcon | null {
  if (!isIco(bytes)) return null;
  const count = bytes.readUInt16LE(4);
  if (count === 0 || count > MAX_ENTRIES || bytes.length < 6 + count * 16) return null;

  const entries: Entry[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    const entry: Entry = {
      width: bytes.readUInt8(at) || 256,
      height: bytes.readUInt8(at + 1) || 256,
      bitCount: bytes.readUInt16LE(at + 6),
      size: bytes.readUInt32LE(at + 8),
      offset: bytes.readUInt32LE(at + 12),
    };
    if (
      entry.size > 0 &&
      entry.offset >= 6 + count * 16 &&
      entry.offset + entry.size <= bytes.length
    )
      entries.push(entry);
  }
  // Smallest image at least the preferred size, else the largest; deeper color wins ties.
  entries.sort((a, b) => {
    const fitA = a.width >= preferredSize ? 0 : 1;
    const fitB = b.width >= preferredSize ? 0 : 1;
    if (fitA !== fitB) return fitA - fitB;
    if (a.width !== b.width) return fitA === 0 ? a.width - b.width : b.width - a.width;
    return b.bitCount - a.bitCount;
  });

  for (const entry of entries) {
    const data = bytes.subarray(entry.offset, entry.offset + entry.size);
    if (data.subarray(0, 8).equals(PNG_SIGNATURE)) return { kind: "png", data: Buffer.from(data) };
    const bitmap = decodeDib(data);
    if (bitmap) return bitmap;
  }
  return null;
}

function decodeDib(dib: Buffer): DecodedIcon | null {
  if (dib.length < 40) return null;
  const headerSize = dib.readUInt32LE(0);
  if (headerSize < 40 || headerSize > dib.length) return null;
  const width = dib.readInt32LE(4);
  const doubledHeight = dib.readInt32LE(8);
  const bitCount = dib.readUInt16LE(14);
  const compression = dib.readUInt32LE(16);
  const colorsUsed = dib.readUInt32LE(32);
  const height = Math.trunc(Math.abs(doubledHeight) / 2);
  const bottomUp = doubledHeight > 0;
  if (width <= 0 || width > MAX_DIMENSION || height <= 0 || height > MAX_DIMENSION) return null;
  if (![1, 4, 8, 24, 32].includes(bitCount)) return null;
  // BI_RGB, or BI_BITFIELDS with the standard 32-bit layout.
  if (compression !== 0 && !(compression === 3 && bitCount === 32)) return null;

  const paletteSize = bitCount <= 8 ? colorsUsed || 1 << bitCount : 0;
  if (paletteSize > 256) return null;
  const paletteAt = headerSize + (compression === 3 && headerSize === 40 ? 12 : 0);
  const pixelsAt = paletteAt + paletteSize * 4;
  const stride = Math.ceil((width * bitCount) / 32) * 4;
  const maskStride = Math.ceil(width / 32) * 4;
  const maskAt = pixelsAt + stride * height;
  if (pixelsAt + stride * height > dib.length) return null;
  const hasMask = maskAt + maskStride * height <= dib.length;

  const out = Buffer.alloc(width * height * 4);
  let anyAlpha = false;
  for (let y = 0; y < height; y++) {
    const row = bottomUp ? height - 1 - y : y;
    const rowAt = pixelsAt + row * stride;
    for (let x = 0; x < width; x++) {
      let b: number;
      let g: number;
      let r: number;
      let a = 255;
      if (bitCount === 32 || bitCount === 24) {
        const at = rowAt + x * (bitCount / 8);
        b = dib[at] ?? 0;
        g = dib[at + 1] ?? 0;
        r = dib[at + 2] ?? 0;
        if (bitCount === 32) {
          a = dib[at + 3] ?? 0;
          if (a !== 0) anyAlpha = true;
        }
      } else {
        const bit = x * bitCount;
        const byte = dib[rowAt + (bit >> 3)] ?? 0;
        const index = (byte >> (8 - bitCount - (bit & 7))) & ((1 << bitCount) - 1);
        if (index >= paletteSize) return null;
        const at = paletteAt + index * 4;
        b = dib[at] ?? 0;
        g = dib[at + 1] ?? 0;
        r = dib[at + 2] ?? 0;
      }
      const o = (y * width + x) * 4;
      out[o] = b;
      out[o + 1] = g;
      out[o + 2] = r;
      out[o + 3] = a;
    }
  }

  // Without alpha in the image (or below 32 bpp), the AND mask marks transparent pixels.
  const useMask = hasMask && (bitCount < 32 || !anyAlpha);
  for (let y = 0; y < height; y++) {
    const row = bottomUp ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (useMask) {
        const byte = dib[maskAt + row * maskStride + (x >> 3)] ?? 0;
        out[o + 3] = (byte >> (7 - (x & 7))) & 1 ? 0 : 255;
      } else if (bitCount === 32 && !anyAlpha) {
        out[o + 3] = 255;
      }
      const a = out[o + 3] ?? 255;
      if (a < 255) {
        out[o] = Math.round(((out[o] ?? 0) * a) / 255);
        out[o + 1] = Math.round(((out[o + 1] ?? 0) * a) / 255);
        out[o + 2] = Math.round(((out[o + 2] ?? 0) * a) / 255);
      }
    }
  }
  return { kind: "bitmap", width, height, bgra: out };
}
