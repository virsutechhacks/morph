import { describe, expect, test } from "vitest";
import {
  apiCredentialMessageSchema,
  apiHealthSchema,
  autoMorphCommandSchema,
  autoMorphPreferencesSchema,
  credentialStatusSchema,
  defaultAutoMorphPreferences,
  gatewayKeyInputSchema,
  httpsOriginSchema,
  ipcContract,
  ipcEventContract,
  workspaceCommandSchema,
} from "./index.js";

const fakeKey = "test-key-0000000000000000";

describe("credential contracts (AD-47)", () => {
  test("accept a printable key and trim surrounding whitespace", () => {
    expect(gatewayKeyInputSchema.parse({ key: `  ${fakeKey}\n` })).toEqual({ key: fakeKey });
  });
  test("reject short, spaced, non-ASCII or extra-field input", () => {
    for (const key of ["short", "has space inside 0000", "ключ-0000000000000000", "x".repeat(513)])
      expect(gatewayKeyInputSchema.safeParse({ key }).success).toBe(false);
    expect(gatewayKeyInputSchema.safeParse({ key: fakeKey, extra: 1 }).success).toBe(false);
  });
  test("status carries no key material", () => {
    const status = { secureStorage: "available", stored: true, packaged: true };
    expect(credentialStatusSchema.parse(status)).toEqual(status);
    expect(credentialStatusSchema.safeParse({ ...status, key: fakeKey }).success).toBe(false);
    expect(
      ipcContract["credential:status"].response.safeParse({ ok: true, value: status }).success,
    ).toBe(true);
  });
  test("the API learns of a replaced or removed key only through a strict message", () => {
    expect(apiCredentialMessageSchema.parse({ type: "credential" })).toEqual({
      type: "credential",
    });
    expect(
      apiCredentialMessageSchema.safeParse({ type: "credential", gatewayKey: "" }).success,
    ).toBe(false);
    const health = {
      status: "ok",
      version: "0",
      gatewayCredential: "configured",
      credentialSource: "secure-storage",
      models: { analysis: "a", generation: "g" },
    };
    expect(apiHealthSchema.parse(health).credentialSource).toBe("secure-storage");
  });
});

describe("Auto Morph contracts (AD-47)", () => {
  test("is off by default with no sites", () => {
    expect(autoMorphPreferencesSchema.parse(defaultAutoMorphPreferences)).toEqual({
      enabled: false,
      sites: [],
    });
  });
  test("origins are canonical https origins", () => {
    for (const ok of [
      "https://en.wikipedia.org",
      "https://news.ycombinator.com",
      "https://a.b:8443",
    ])
      expect(httpsOriginSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      "http://example.com",
      "https://Example.com",
      "https://example.com/",
      "https://example.com:443",
      "https://user@example.com",
      "https://example.com/path",
    ])
      expect(httpsOriginSchema.safeParse(bad).success).toBe(false);
  });
  test("sites are unique and bounded", () => {
    const site = { origin: "https://example.com", objective: "Key facts" };
    expect(
      autoMorphPreferencesSchema.safeParse({ enabled: true, sites: [site, site] }).success,
    ).toBe(false);
    const many = Array.from({ length: 51 }, (_, i) => ({
      ...site,
      origin: `https://s${i}.example`,
    }));
    expect(autoMorphPreferencesSchema.safeParse({ enabled: true, sites: many }).success).toBe(
      false,
    );
  });
  test("enabling requires the acknowledgement and allow names a live document, not an origin", () => {
    expect(autoMorphCommandSchema.safeParse({ type: "enable" }).success).toBe(false);
    expect(autoMorphCommandSchema.safeParse({ type: "enable", acknowledged: true }).success).toBe(
      true,
    );
    expect(
      autoMorphCommandSchema.safeParse({
        type: "allow",
        origin: "https://example.com",
        objective: "x",
      }).success,
    ).toBe(false);
    expect(ipcEventContract["automorph:changed"]).toBe(autoMorphPreferencesSchema);
  });
});

describe("workspace confirmation (AD-47)", () => {
  test("continue carries only the workspace and generation identities", () => {
    const ids = {
      workspaceId: "6f1c2a52-8f3e-4d4c-9c3b-2b1d6a0e9f10",
      generationId: "0b6f5f0e-1c1e-4a54-8f7e-3d4b2c1a0f9e",
    };
    expect(workspaceCommandSchema.safeParse({ ...ids, type: "continue" }).success).toBe(true);
    expect(
      workspaceCommandSchema.safeParse({ ...ids, type: "continue", sources: [] }).success,
    ).toBe(false);
  });
});
