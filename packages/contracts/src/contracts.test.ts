import { describe, expect, test } from "vitest";
import { apiEnvironmentSchema } from "./env.js";
import { MorphError, morphErrorPayloadSchema } from "./errors.js";
import { ipcContract } from "./ipc.js";

describe("environment validation", () => {
  test("accepts approved free-model ids without a key", () => {
    const env = apiEnvironmentSchema.parse({
      MORPH_ANALYSIS_MODEL: "google/gemini-3.6-flash-free",
      MORPH_GENERATION_MODEL: "google/gemini-4-hydrogen-free",
    });
    expect(env.THESYS_API_KEY).toBeUndefined();
  });
  test("rejects malformed model ids", () => {
    expect(
      apiEnvironmentSchema.safeParse({
        MORPH_ANALYSIS_MODEL: "gemini",
        MORPH_GENERATION_MODEL: "x/y",
      }).success,
    ).toBe(false);
  });
});

describe("typed errors", () => {
  test("MorphError round-trips through its payload schema", () => {
    const err = new MorphError({
      code: "api.unavailable",
      message: "API not running",
      source: "desktop",
      retryable: true,
    });
    expect(morphErrorPayloadSchema.parse(err.toPayload())).toEqual(err.toPayload());
  });
});

describe("IPC contract", () => {
  test("theme:set rejects values outside the enum", () => {
    expect(ipcContract["theme:set"].request.safeParse("sepia").success).toBe(false);
    expect(ipcContract["theme:set"].request.safeParse("dark").success).toBe(true);
  });
});
