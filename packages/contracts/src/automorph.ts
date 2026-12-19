import { z } from "zod";
import { tabIdSchema } from "./browser.js";

const objective = z.string().trim().min(1).max(1000);
/**
 * An https origin such as https://en.wikipedia.org, in the canonical form URL.origin reports:
 * lowercase ASCII host and no default port. Main derives it from the live tab.
 */
export const httpsOriginSchema = z
  .string()
  .max(2048)
  .regex(/^https:\/\/(?:[a-z0-9-]+\.)*[a-z0-9-]+(?::(?!443$)[1-9]\d{0,4})?$/);
/** One origin the user allowed for Auto Morph, with the objective used for its pages. */
export const autoMorphSiteSchema = z.strictObject({ origin: httpsOriginSchema, objective });
export type AutoMorphSite = z.infer<typeof autoMorphSiteSchema>;
export const maxAutoMorphSites = 50;
/**
 * Opt-in Auto Morph (ADR-002, AD-47). Off by default. It applies only to allowed origins, only to
 * eligible public pages, and never before the user turned it on with an informed acknowledgement.
 */
export const autoMorphPreferencesSchema = z.strictObject({
  enabled: z.boolean(),
  sites: z
    .array(autoMorphSiteSchema)
    .max(maxAutoMorphSites)
    .refine((sites) => new Set(sites.map((s) => s.origin)).size === sites.length),
});
export type AutoMorphPreferences = z.infer<typeof autoMorphPreferencesSchema>;
export const defaultAutoMorphPreferences: AutoMorphPreferences = { enabled: false, sites: [] };

const document = {
  tabId: tabIdSchema,
  pageInstanceId: z.int().positive(),
  navigationEpoch: z.int().nonnegative(),
};
/**
 * enable needs the acknowledgement. allow takes the origin from the live tab in main, never from
 * the renderer, and records the objective as that origin's consent.
 */
export const autoMorphCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("enable"), acknowledged: z.literal(true) }),
  z.strictObject({ type: z.literal("disable") }),
  z.strictObject({ ...document, type: z.literal("allow"), objective }),
  z.strictObject({ type: z.literal("remove"), origin: httpsOriginSchema }),
]);
export type AutoMorphCommand = z.infer<typeof autoMorphCommandSchema>;
