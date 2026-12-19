import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analysisFrameSchema, packRequestLimits } from "@morph/contracts";
import { afterEach, expect, test, vi } from "vitest";
import { draft, fixture } from "../../../packages/ai-orchestrator/test/fixture.js";
import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";

const sessionToken = crypto.randomUUID();
const url = "/v1/analysis";
const headers = { authorization: `Bearer ${sessionToken}`, "content-type": "application/json" };
const servers: ReturnType<typeof buildServer>[] = [];
const dirs: string[] = [];
function setup(mode: "ready" | "disabled" | "packaged" | "missing" | "mismatch") {
  const dir = mkdtempSync(join(tmpdir(), "morph-analysis-"));
  dirs.push(dir);
  const config = loadConfig({ env: {}, gatewayKey: mode === "missing" ? undefined : "fixture" });
  if (mode === "ready" || mode === "mismatch") {
    config.MORPH_P8_AUTHORIZED = "yes";
    config.MORPH_P8_VERIFIED_FREE_MODEL =
      mode === "ready" ? config.MORPH_ANALYSIS_MODEL : "google/gemini-4-hydrogen-free";
  }
  const app = buildServer({
    sessionToken,
    config,
    devEnvFile: mode === "packaged" ? undefined : join(dir, ".env.local"),
  });
  servers.push(app);
  return app;
}
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const app of servers.splice(0)) await app.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
test("session auth, packaged denial, strict input and pre-parse body limit", async () => {
  const app = setup("disabled");
  const payload = await fixture();
  expect((await app.inject({ method: "POST", url, payload })).statusCode).toBe(401);
  expect(
    (await app.inject({ method: "POST", url, headers, payload: { ...payload, consent: false } }))
      .statusCode,
  ).toBe(400);
  expect(
    (
      await app.inject({
        method: "POST",
        url,
        headers,
        payload: { content: "a".repeat(packRequestLimits.analysis) },
      })
    ).statusCode,
  ).toBe(413);
  expect(
    (await setup("packaged").inject({ method: "POST", url, headers, payload })).statusCode,
  ).toBe(404);
});
test.each(["disabled", "missing", "mismatch"] as const)(
  "fails closed on %s credentials or approval",
  async (mode) => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const res = await setup(mode).inject({
      method: "POST",
      url,
      headers,
      payload: await fixture(),
    });
    expect(res.body).toContain(
      mode === "missing" ? "credentials.missing" : "analysis.unauthorized",
    );
    expect(network).not.toHaveBeenCalled();
  },
);
test("authenticated SSE requires a matching one-time repair confirmation", async () => {
  const local = globalThis.fetch;
  let calls = 0;
  vi.stubGlobal("fetch", async () =>
    Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: ++calls === 1 ? "{" : JSON.stringify(draft) },
        },
      ],
    }),
  );
  const app = setup("ready");
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const input = await fixture();
  const request = (path: string, payload: unknown) =>
    local(base + path, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
  const res = await request(url, input);
  const states = [];
  let buffer = "";
  if (!res.body) throw new Error("Missing SSE");
  for await (const bytes of res.body) {
    buffer += Buffer.from(bytes).toString();
    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";
    for (const event of events) {
      const frame = analysisFrameSchema.parse(JSON.parse(event.slice(6)));
      if ("check" in frame) {
        expect(calls).toBe(1);
        expect(
          (await request(`${url}/repair`, { ...frame, generationId: crypto.randomUUID() })).status,
        ).toBe(409);
        expect((await request(`${url}/repair`, frame)).status).toBe(204);
        expect((await request(`${url}/repair`, frame)).status).toBe(409);
      } else states.push(frame.state);
    }
  }
  expect(states).toEqual(["analyzing", "validating", "analyzing", "validating", "completed"]);
  expect(calls).toBe(2);
});

test("desktop through Fastify and SDK rechecks evidence for repair, completion and cache hits", async () => {
  const { analysisClient } = await import("../../desktop/src/analysis-client.js");
  const { AnalysisCoordinator } = await import("../../desktop/src/analysis.js");
  const local = globalThis.fetch;
  const provider = vi
    .fn(async () =>
      Response.json({
        choices: [{ finish_reason: "stop", message: { content: JSON.stringify(draft) } }],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }),
    );
  vi.stubGlobal("fetch", (target: string, init: RequestInit) =>
    String(target).startsWith("http://127.0.0.1:") ? local(target, init) : provider(),
  );
  const app = setup("ready");
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const { pack, generationId } = await fixture("Orchid flowers", 2);
  const eligible = vi.fn(async () => true),
    resolve = vi.fn(async () => true);
  const coordinator = new AnalysisCoordinator({
    analyze: analysisClient(Number(new URL(base).port), sessionToken),
    inspect: async () => ({ pack }),
    eligible,
    current: () => true,
    resolve,
    progress: () => {},
  });
  const request = {
    generationId,
    requestId: pack.requestId,
    consent: true as const,
    context: { objective: pack.objective, sources: pack.sources.map((s) => s.key) },
  };
  const result = await coordinator.start(request);
  expect(result).toMatchObject({
    state: "completed",
    metrics: { attempts: 2, cache: "miss", evidence: "verified" },
  });
  expect(eligible).toHaveBeenCalledTimes(6);
  expect(resolve).toHaveBeenCalledWith(pack.records[0]?.reference);
  const second = await coordinator.start({ ...request, generationId: crypto.randomUUID() });
  expect(second).toMatchObject({
    state: "completed",
    metrics: { attempts: 0, cache: "hit", consumed: 2 },
  });
  expect(eligible).toHaveBeenCalledTimes(10);
  expect(resolve).toHaveBeenCalledTimes(2);
  expect(provider).toHaveBeenCalledTimes(2);
  console.info({
    simulatedRepairMs: result.metrics?.durationMs,
    cacheHitMs: second.metrics?.durationMs,
  });
});

test("closing the authenticated stream aborts the in-flight SDK request without a retry", async () => {
  const local = globalThis.fetch;
  const started = Promise.withResolvers<AbortSignal>();
  const network = vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        const signal = init.signal;
        if (!signal) throw new Error("Missing SDK signal");
        started.resolve(signal);
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
  );
  vi.stubGlobal("fetch", network);
  const app = setup("ready");
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const abort = new AbortController();
  const res = await local(base + url, {
    method: "POST",
    headers,
    body: JSON.stringify(await fixture()),
    signal: abort.signal,
  });
  expect(res.ok).toBe(true);
  const upstream = await started.promise;
  expect(upstream.aborted).toBe(false);
  abort.abort();
  await vi.waitFor(() => expect(upstream.aborted).toBe(true));
  expect(network).toHaveBeenCalledTimes(1);
});
