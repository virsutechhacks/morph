import { MorphError, type MorphErrorCode } from "@morph/contracts";

export function failure(code: MorphErrorCode, message: string) {
  return new MorphError({
    code,
    message,
    source: code.startsWith("gateway.") ? "gateway" : "api",
    retryable:
      code === "gateway.provider_error" || code === "analysis.timeout" || code === "analysis.busy",
  });
}
