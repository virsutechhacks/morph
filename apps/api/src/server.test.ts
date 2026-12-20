import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiHealthSchema } from "@morph/contracts";
import { afterEach, describe, expect, test } from "vitest";
import { defaultModels, loadConfig } from "./config.js";
import { GatewayCredential } from "./credential.js";
import { buildServer } from "./server.js";

const token = randomBytes(32).toString("base64url");
const servers: Array<{ close: () => Promise<unknown> }> = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

describe("managed local API", () => {
  test("rejects requests without the session token", async () => {
    const app = buildServer({ sessionToken: token, config: loadConfig({ env: {} }) });
    servers.push(app);
    const res = await app.inject({ method: "GET", url: "/v1/health" });
    expect(res.statusCode).toBe(401);
  });

  test("reports credential status without exposing the key", async () => {
    const secret = "sk-th-test-not-a-real-key";
    const app = buildServer({
      sessionToken: token,
      config: loadConfig({ env: {}, gatewayKey: secret }),
    });
    servers.push(app);
    const res = await app.inject({
      method: "GET",
      url: "/v1/health",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(secret);
    const health = apiHealthSchema.parse(res.json());
    expect(health.gatewayCredential).toBe("configured");
    expect(health.models.analysis).toBe(defaultModels.MORPH_ANALYSIS_MODEL);
    // Without a benchmark ledger a packaged build counts requests per API session (AD-49).
    expect(health.accounting).toBe("session");
  });

  test("reports a missing credential", async () => {
    const app = buildServer({ sessionToken: token, config: loadConfig({ env: {} }) });
    servers.push(app);
    const res = await app.inject({
      method: "GET",
      url: "/v1/health",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(apiHealthSchema.parse(res.json()).gatewayCredential).toBe("missing");
  });

  test("a replaced or removed secure-storage key changes status without a restart", async () => {
    const credential = new GatewayCredential(undefined);
    const app = buildServer({ sessionToken: token, config: loadConfig({ env: {} }), credential });
    servers.push(app);
    const health = async () =>
      apiHealthSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: "/v1/health",
            headers: { authorization: `Bearer ${token}` },
          })
        ).json(),
      );
    expect(await health()).toMatchObject({
      gatewayCredential: "missing",
      credentialSource: "none",
    });
    credential.replace("sk-th-test-not-a-real-key");
    expect(await health()).toMatchObject({
      gatewayCredential: "configured",
      credentialSource: "secure-storage",
    });
    credential.replace(undefined);
    expect((await health()).gatewayCredential).toBe("missing");
  });

  test("a development key keeps precedence over a stored key", () => {
    const credential = new GatewayCredential("dev-key-from-env-file", "stored-key-value");
    expect(credential.source).toBe("development");
    credential.replace(undefined);
    expect(credential.key).toBe("dev-key-from-env-file");
    expect(new GatewayCredential(undefined, "stored-key-value").source).toBe("secure-storage");
  });

  test("binds loopback only on a dynamically assigned port", async () => {
    const app = buildServer({ sessionToken: token, config: loadConfig({ env: {} }) });
    servers.push(app);
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    expect(typeof address === "object" && address?.address).toBe("127.0.0.1");
    expect(typeof address === "object" && address?.port).toBeGreaterThan(0);
  });

  test("rejects malformed model configuration", () => {
    expect(() => loadConfig({ env: { MORPH_ANALYSIS_MODEL: "not a model" } })).toThrow(
      /MORPH_ANALYSIS_MODEL/,
    );
  });
});

test("Neon is the default generation model and Hydrogen stays an explicit choice (AD-54)", () => {
  expect(loadConfig({ env: {}, gatewayKey: "fixture-key-0000" }).MORPH_GENERATION_MODEL).toBe(
    "google/gemini-4-neon-free",
  );
  expect(
    loadConfig({
      env: { MORPH_GENERATION_MODEL: "google/gemini-4-hydrogen-free" },
      gatewayKey: "fixture-key-0000",
    }).MORPH_GENERATION_MODEL,
  ).toBe("google/gemini-4-hydrogen-free");
  // Only approved free models: a paid id is a configuration error, never a fallback.
  expect(() =>
    loadConfig({ env: { MORPH_GENERATION_MODEL: "google/gemini-4-neon" }, gatewayKey: "k" }),
  ).toThrow(/MORPH_GENERATION_MODEL/);
});

test("P14F's fixed generation model is process-scoped and needs the P14F authorization", () => {
  const dir = mkdtempSync(join(tmpdir(), "morph-p14f-config-"));
  const devEnvFile = join(dir, ".env.local");
  writeFileSync(devEnvFile, "MORPH_GENERATION_MODEL=google/gemini-4-hydrogen-free\n");
  try {
    const neon = "google/gemini-4-neon-free";
    expect(
      loadConfig({
        env: { MORPH_P14F_AUTHORIZED: "yes", MORPH_P14F_GENERATION_MODEL: neon },
        devEnvFile,
      }).MORPH_GENERATION_MODEL,
    ).toBe(neon);
    // Without the authorization, or in a packaged build, the configured model stays.
    expect(
      loadConfig({ env: { MORPH_P14F_GENERATION_MODEL: neon }, devEnvFile }).MORPH_GENERATION_MODEL,
    ).toBe("google/gemini-4-hydrogen-free");
    expect(
      loadConfig({
        env: { MORPH_P14F_AUTHORIZED: "yes", MORPH_P14F_GENERATION_MODEL: neon },
        gatewayKey: "fixture-key-0000",
      }).MORPH_P14F_GENERATION_MODEL,
    ).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P14D model choice and benchmark candidate are process-scoped, authorized and free only", () => {
  const dir = mkdtempSync(join(tmpdir(), "morph-p14d-config-"));
  const devEnvFile = join(dir, ".env.local");
  writeFileSync(devEnvFile, "MORPH_GENERATION_MODEL=google/gemini-4-hydrogen-free\n");
  try {
    const neon = "google/gemini-4-neon-free";
    const hydrogen = "google/gemini-4-hydrogen-free";
    const authorized = loadConfig({
      env: {
        MORPH_P14D_AUTHORIZED: "yes",
        MORPH_P14D_GENERATION_MODEL: neon,
        MORPH_P14D_CANDIDATE: hydrogen,
      },
      devEnvFile,
    });
    expect(authorized.MORPH_GENERATION_MODEL).toBe(neon);
    expect(authorized.MORPH_P14D_CANDIDATE).toBe(hydrogen);
    // Without the process authorization, or in a packaged build, both are ignored.
    const unauthorized = loadConfig({ env: { MORPH_P14D_CANDIDATE: neon }, devEnvFile });
    expect(unauthorized.MORPH_P14D_CANDIDATE).toBeUndefined();
    expect(unauthorized.MORPH_GENERATION_MODEL).toBe(hydrogen);
    const packaged = loadConfig({
      env: { MORPH_P14D_AUTHORIZED: "yes", MORPH_P14D_CANDIDATE: neon },
      gatewayKey: "fixture-key-0000",
    });
    expect(packaged.MORPH_P14D_CANDIDATE).toBeUndefined();
    // A candidate equal to the primary is not a comparison.
    expect(
      loadConfig({
        env: { MORPH_P14D_AUTHORIZED: "yes", MORPH_P14D_CANDIDATE: hydrogen },
        devEnvFile,
      }).MORPH_P14D_CANDIDATE,
    ).toBeUndefined();
    // Only approved free model identifiers are accepted.
    expect(() =>
      loadConfig({
        env: { MORPH_P14D_AUTHORIZED: "yes", MORPH_P14D_CANDIDATE: "google/gemini-4-pro" },
        devEnvFile,
      }),
    ).toThrow(/Invalid API environment/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
