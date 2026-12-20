import { expect, test } from "vitest";
import type { Evidence, EvidenceMedia } from "./context.js";
import { displayableMedia, mediaRegistry } from "./media.js";

const media = (src: string, w = 800, h = 600): EvidenceMedia => ({
  src,
  width: w,
  height: h,
  naturalWidth: w,
  naturalHeight: h,
  alt: null,
  caption: null,
  href: null,
  credit: null,
});

test("only images the renderer can show are displayable (P14F)", () => {
  expect(displayableMedia(media("https://upload.example.org/a/photo.jpg"))).toBe(true);
  // Raster thumbnails of vector originals are fine; the originals and animations are not.
  expect(displayableMedia(media("https://upload.example.org/thumb/D.svg/500px-D.svg.png"))).toBe(
    true,
  );
  expect(displayableMedia(media("https://upload.example.org/Orbit.gif"))).toBe(false);
  expect(displayableMedia(media("https://upload.example.org/thumb/a.gif/500px-a.gif?x=1"))).toBe(
    false,
  );
  expect(displayableMedia(media("https://upload.example.org/logo.svg"))).toBe(false);
  // Icon-sized images carry no content; unknown sizes are not held against an image.
  expect(displayableMedia(media("https://upload.example.org/icon.png", 32, 32))).toBe(false);
  expect(displayableMedia(media("https://upload.example.org/poster.jpg", 0, 0))).toBe(true);
  expect(displayableMedia(media("http://upload.example.org/a.jpg"))).toBe(false);
});

test("a record's own image registers bound to that record; undisplayable images never do", () => {
  const base = {
    region: "main",
    instructionLike: false,
    headings: [],
    fields: [],
    text: "x",
  };
  const records = [
    {
      ...base,
      kind: "image",
      reference: { unit: "block", presence: "present" },
      media: media("https://a.example.org/spin.gif"),
    },
    {
      ...base,
      kind: "dataset",
      reference: { unit: "record", presence: "present" },
      media: media("https://a.example.org/poster.jpg", 0, 0),
    },
    {
      ...base,
      kind: "image",
      reference: { unit: "block", presence: "present" },
      media: media("https://a.example.org/figure.png"),
    },
    {
      ...base,
      kind: "paragraph",
      reference: { unit: "block", presence: "present" },
      media: media("https://a.example.org/x.png"),
    },
  ] as unknown as Evidence[];
  expect(mediaRegistry(records).map((a) => [a.id, a.alias, a.ofRecord])).toEqual([
    ["m1", "e2", true],
    ["m2", "e3", false],
  ]);
});
