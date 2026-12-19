import { z } from "zod";

/** Health of the managed local API (AD-08). Reports credential status, never values. */
export const apiHealthSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  generationPaused: z.boolean().optional(),
  workspacePaused: z.boolean().optional(),
  gatewayCredential: z.enum(["configured", "missing"]),
  models: z.object({ analysis: z.string(), generation: z.string() }),
});
export type ApiHealth = z.infer<typeof apiHealthSchema>;

export const apiConnectionStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("starting") }),
  z.object({ state: z.literal("ready"), health: apiHealthSchema }),
  z.object({ state: z.literal("stopped"), reason: z.string() }),
  z.object({ state: z.literal("failed"), reason: z.string() }),
]);
export type ApiConnectionState = z.infer<typeof apiConnectionStateSchema>;

/** Messages between Electron main and the API utility process. */
export const apiBootstrapMessageSchema = z.object({
  type: z.literal("bootstrap"),
  /** Per-session random bearer token; every HTTP request must present it. */
  sessionToken: z.string().min(32),
  /** Gateway key from secure storage (packaged) when available; absent in development. */
  gatewayKey: z.string().min(1).optional(),
  /** Development only: absolute path of apps/api/.env.local to load (git-ignored). */
  devEnvFile: z.string().min(1).optional(),
});
export type ApiBootstrapMessage = z.infer<typeof apiBootstrapMessageSchema>;

export const apiReadyMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("listening"), port: z.number().int().min(1).max(65535) }),
  z.object({ type: z.literal("fatal"), reason: z.string() }),
]);
export type ApiReadyMessage = z.infer<typeof apiReadyMessageSchema>;
