import { z } from "zod";

/**
 * A user-provided OpenUI Gateway key (AD-09, AD-47). Only main's `credential:set` handler accepts
 * it. It is never echoed, stored in renderer state, logged or returned.
 */
export const gatewayKeyInputSchema = z.strictObject({
  key: z
    .string()
    .trim()
    .min(16)
    .max(512)
    .regex(/^[\x21-\x7E]+$/),
});
export type GatewayKeyInput = z.infer<typeof gatewayKeyInputSchema>;

/** Credential status only: never the key, its length or any part of it. */
export const credentialStatusSchema = z.strictObject({
  /** Whether Electron safeStorage can encrypt on this system. */
  secureStorage: z.enum(["available", "unavailable"]),
  /** Whether an encrypted key is saved in this profile. */
  stored: z.boolean(),
  /** Development builds keep apps/api/.env.local, which takes precedence when it holds a key. */
  packaged: z.boolean(),
});
export type CredentialStatus = z.infer<typeof credentialStatusSchema>;
