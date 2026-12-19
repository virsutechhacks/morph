import { randomBytes } from "node:crypto";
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
