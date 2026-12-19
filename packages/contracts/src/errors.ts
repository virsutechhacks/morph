import { z } from "zod";

/** Shared error codes across capture, IPC, API, Gateway and actions (AD-11). */
export const morphErrorCodeSchema = z.enum([
  "ipc.invalid_sender",
  "ipc.invalid_payload",
  "api.unavailable",
  "api.unauthorized",
  "api.invalid_request",
  "config.invalid_environment",
  "credentials.missing",
  "credentials.secure_storage_unavailable",
  "generation.invalid",
  "generation.incomplete",
  "generation.timeout",
  "analysis.unauthorized",
  "analysis.ineligible",
  "analysis.invalid_output",
  "analysis.invalid_evidence",
  "analysis.truncated",
  "analysis.unsupported",
  "analysis.cancelled",
  "analysis.stale",
  "analysis.busy",
  "analysis.timeout",
  "gateway.budget_exhausted",
  "gateway.billing_blocked",
  "gateway.limit_exceeded",
  "gateway.promotion_blocked",
  "gateway.authentication_failed",
  "gateway.provider_error",
  "browser.unknown_tab",
  "browser.unknown_space",
  "browser.unknown_favorite",
  "browser.invalid_navigation",
  "browser.invalid_operation",
  "browser.window_unavailable",
  "context.capacity",
  "context.unavailable",
  "capture.unavailable",
  "capture.not_ready",
  "capture.stale",
  "capture.timeout",
  "capture.cancelled",
  "capture.invalid_result",
  "capture.failed",
  "internal.unexpected",
]);
export type MorphErrorCode = z.infer<typeof morphErrorCodeSchema>;

export const morphErrorSourceSchema = z.enum([
  "desktop",
  "renderer",
  "api",
  "gateway",
  "persistence",
]);
export type MorphErrorSource = z.infer<typeof morphErrorSourceSchema>;

/** Serializable error payload: safe to cross IPC/HTTP. Never contains secrets or page content. */
export const morphErrorPayloadSchema = z.object({
  code: morphErrorCodeSchema,
  message: z.string().min(1).max(2000),
  source: morphErrorSourceSchema,
  retryable: z.boolean(),
});
export type MorphErrorPayload = z.infer<typeof morphErrorPayloadSchema>;

export class MorphError extends Error {
  override readonly name = "MorphError";
  readonly code: MorphErrorCode;
  readonly source: MorphErrorSource;
  readonly retryable: boolean;

  constructor(payload: MorphErrorPayload, options?: { cause?: unknown }) {
    super(payload.message, options);
    this.code = payload.code;
    this.source = payload.source;
    this.retryable = payload.retryable;
  }

  toPayload(): MorphErrorPayload {
    return {
      code: this.code,
      message: this.message,
      source: this.source,
      retryable: this.retryable,
    };
  }
}

/** Discriminated result used at every boundary instead of throwing across IPC/HTTP. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: MorphErrorPayload };

export const resultSchema = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), value }),
    z.object({ ok: z.literal(false), error: morphErrorPayloadSchema }),
  ]);
