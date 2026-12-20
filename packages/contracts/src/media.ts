import { z } from "zod";
import { tabIdSchema } from "./browser.js";
import { type Evidence, type EvidenceMedia, mediaView } from "./context.js";

/**
 * Trusted media registry (P14D, AD-51). Assets are derived deterministically from the image
 * evidence of one pinned pack, in pack order, so the API, main and the renderer agree on every id
 * without new state. The model only ever sees an asset id such as "m1" and descriptive metadata.
 * It can never supply an image address. Only main retrieves an image, and only for a registered
 * asset of the generation that requested it.
 */
export const mediaAlias = z.string().regex(/^m(?:[1-9]|1[0-2])$/);
export const maxMediaAssets = 12;

export interface MediaAsset {
  /** Registry id, m1..m12. */
  id: string;
  /**
   * The image's evidence alias in the same pack (e1..e99), used for citation and inspection. For a
   * record's own image (a product photo, a poster) it is that record: the image belongs to it.
   */
  alias: string;
  /** True when the image is a record's own image rather than a standalone figure. */
  ofRecord: boolean;
  /** Zero-based pack record index. */
  index: number;
  media: EvidenceMedia;
  headings: readonly string[];
}

// An https address with a host and no user information. Main applies the full network policy.
const plausible = (src: string) => /^https:\/\/[^/?#@\s]+(?:[/?#][^\s]*)?$/i.test(src);

/**
 * Whether an image can actually be shown (P14F). Main re-encodes PNG and JPEG only: animated GIF
 * and SVG originals can never display, and icon-sized images carry no content. Excluding them
 * keeps registry slots for images that render. Sizes of 0 mean unknown and are not held against
 * an image.
 */
export function displayableMedia(media: EvidenceMedia): boolean {
  if (!plausible(media.src)) return false;
  const path = (media.src.replace(/^https:\/\/[^/?#]+/i, "").split(/[?#]/)[0] ?? "").toLowerCase();
  if (/\.(?:gif|svg|svgz|ico)$/.test(path)) return false;
  const width = media.naturalWidth || media.width;
  const height = media.naturalHeight || media.height;
  return !(width && height && (width < 96 || height < 64));
}

/**
 * Main-region, currently present image evidence with an https source and text that does not read
 * as instructions. Anything else stays out of the registry and therefore cannot be displayed.
 */
export function mediaRegistry(records: readonly Evidence[]): MediaAsset[] {
  const assets: MediaAsset[] = [];
  records.forEach((record, index) => {
    const media = record.media;
    if (
      assets.length >= maxMediaAssets ||
      index >= 99 ||
      (record.kind !== "image" && record.reference.unit !== "record") ||
      !media ||
      !displayableMedia(media) ||
      record.region !== "main" ||
      record.instructionLike ||
      record.reference.presence !== "present" ||
      !plausible(media.src)
    )
      return;
    assets.push({
      id: `m${assets.length + 1}`,
      alias: `e${index + 1}`,
      index,
      ofRecord: record.reference.unit === "record",
      media,
      headings: record.headings,
    });
  });
  return assets;
}

/** The descriptive metadata a model may receive for one asset. Never the address. */
export function mediaDescription(asset: MediaAsset) {
  return {
    id: asset.id,
    evidence: asset.alias,
    ...(asset.ofRecord ? { of: "record" as const } : {}),
    ...mediaView(asset.media, asset.headings),
  };
}

const count = z.int().nonnegative();
export const mediaRequestSchema = z.strictObject({
  tabId: tabIdSchema,
  pageInstanceId: count,
  navigationEpoch: count,
  generationId: z.uuid(),
  asset: mediaAlias,
});
export type MediaRequest = z.infer<typeof mediaRequestSchema>;
/** One registered image of a workspace generation's pinned pack (P14H). An asset id only. */
export const workspaceMediaRequestSchema = z.strictObject({
  workspaceId: z.uuid(),
  generationId: z.uuid(),
  asset: mediaAlias,
});
export type WorkspaceMediaRequest = z.infer<typeof workspaceMediaRequestSchema>;
export const mediaFailureSchema = z.enum([
  "unregistered",
  "stale",
  "blocked",
  "network",
  "status",
  "type",
  "size",
  "decode",
  "timeout",
]);
export type MediaFailure = z.infer<typeof mediaFailureSchema>;
/** A re-encoded raster image. SVG, HTML and every other type are refused before decoding. */
export const mediaDataUrl = z
  .string()
  .max(6 * 1024 * 1024)
  .regex(/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/);
export const mediaResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("ready"),
    asset: mediaAlias,
    dataUrl: mediaDataUrl,
    width: z.int().positive().max(4096),
    height: z.int().positive().max(4096),
  }),
  z.strictObject({
    status: z.literal("unavailable"),
    asset: mediaAlias,
    reason: mediaFailureSchema,
  }),
]);
export type MediaResult = z.infer<typeof mediaResultSchema>;
