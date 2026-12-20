import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gateway, streamingGateway } from "@morph/ai-orchestrator";

vi.mock("@morph/ai-orchestrator", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@morph/ai-orchestrator")>();
  return { ...actual, gateway: vi.fn(), streamingGateway: vi.fn() };
});
vi.mock("openai", () => ({
  default: class OfflineOnly {
    constructor() {
      throw new Error("No SDK in route tests");
    }
  },
}));

import type { ApiEnvironment, GenerationFrame } from "@morph/contracts";
import { afterEach, expect, test, vi } from "vitest";
import { draft, fixture } from "../../../packages/ai-orchestrator/test/fixture.js";
import { generationClient } from "../../desktop/src/generation-client.js";
import { loadConfig } from "./config.js";
import { buildServer } from "./server.js";

afterEach(() => vi.unstubAllGlobals());
test.each(["complete", "cancel", "reject", "invalid"] as const)(
  "authenticated composite stream, main review and disconnect (%s)",
  async (mode) => {
    const local = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      if (new URL(url).hostname !== "127.0.0.1")
        throw new Error("External request in loopback test");
      return local(url, init);
    });
    const sessionToken = crypto.randomUUID();
    const controller = new AbortController();
    let calls = 0;
    const model = vi.mocked(gateway);
    model.mockReturnValue(async () => {
      calls++;
      return { text: JSON.stringify(draft), finish: "stop", usage: null };
    });
    vi.mocked(streamingGateway).mockReturnValue(async (_model, _messages, _signal, delta) => {
      calls++;
      delta(
        mode === "invalid" ? 'root = Stack([Heading("e99")])' : 'root = Stack([Heading("e1")])\n',
      );
      return null;
    });
    const app = buildServer({
      config: loadConfig({ env: {}, gatewayKey: "fixture" }),
      sessionToken,
    });
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    const input = { ...(await fixture()), collections: [] };
    const frames: GenerationFrame[] = [];
    try {
      const client = generationClient(Number(new URL(base).port), sessionToken);
      const pending = client(input, controller.signal, async (f) => {
        frames.push(f);
        if (f.state === "review") {
          expect(calls).toBe(1);
          if (mode === "cancel") controller.abort();
          if (mode === "reject") throw new Error("Stale capture");
        }
      });
      if (mode === "complete") {
        await pending;
        expect(frames.map((f) => f.state)).toEqual([
          "analyzing",
          "review",
          "streaming",
          "completed",
        ]);
        expect(calls).toBe(2);
        expect(frames.at(-1)).toMatchObject({
          diagnostics: [{ stage: "analysis" }, { stage: "generation" }],
        });
      } else if (mode === "invalid") {
        await expect(pending).rejects.toMatchObject({ code: "generation.invalid" });
        expect(calls).toBe(3);
        expect(frames.at(-1)).toMatchObject({
          state: "failed",
          diagnostics: [
            { stage: "analysis" },
            { parserError: "evidence" },
            { parserError: "evidence" },
          ],
        });
      } else {
        await expect(pending).rejects.toBeDefined();
        expect(calls).toBe(1);
      }
    } finally {
      controller.abort();
      await app.close();
    }
  },
);

test("a development credential alone cannot resume a stopped benchmark", async () => {
  const sessionToken = crypto.randomUUID();
  const config = loadConfig({ env: {}, gatewayKey: "fixture" });
  const app = buildServer({ sessionToken, config, devEnvFile: "unused" });
  try {
    const headers = { authorization: `Bearer ${sessionToken}` };
    expect(
      (await app.inject({ method: "GET", url: "/v1/health", headers })).json().generationPaused,
    ).toBe(true);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/morph",
          headers,
          payload: { ...(await fixture()), collections: [] },
        })
      ).statusCode,
    ).toBe(404);
  } finally {
    await app.close();
  }
});

test("workspace streams validate every source, and earlier phase flags no longer dispatch", async () => {
  const local = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (new URL(url).hostname !== "127.0.0.1") throw new Error("External request in loopback test");
    return local(url, init);
  });
  vi.mocked(gateway).mockReturnValue(async () => ({
    text: JSON.stringify(draft),
    finish: "stop",
    usage: null,
  }));
  let program =
    'root = Stack([SourceSection(1, [Paragraph("e1")]), SourceSection(2, [Paragraph("e3")])])';
  vi.mocked(streamingGateway).mockReturnValue(async (_m, _p, _s, delta) => {
    delta(program);
    return null;
  });
  const sessionToken = crypto.randomUUID();
  const headers = { authorization: `Bearer ${sessionToken}` };
  const config = loadConfig({ env: {}, gatewayKey: "fixture" });
  const paused = buildServer({
    sessionToken,
    config: { ...config, MORPH_P9_AUTHORIZED: "yes", MORPH_P10_AUTHORIZED: "yes" },
    devEnvFile: "unused",
  });
  const input = { ...(await fixture("Orchid flowers", 2, "flowers", 2)), collections: [] };
  try {
    const health = (await paused.inject({ method: "GET", url: "/v1/health", headers })).json();
    expect(health).toMatchObject({ generationPaused: true, workspacePaused: true });
    for (const url of ["/v1/workspace", "/v1/morph"])
      expect(
        (await paused.inject({ method: "POST", url, headers, payload: input })).statusCode,
      ).toBe(404);
  } finally {
    await paused.close();
  }
  const app = buildServer({ sessionToken, config });
  const url = await app.listen({ host: "127.0.0.1", port: 0 });
  const port = Number(new URL(url).port);
  try {
    for (const payload of [
      { ...input, pack: { ...input.pack, sources: input.pack.sources.slice(0, 1) } },
      {
        ...input,
        collections: [{ alias: "c1", source: 3, host: "ev_0000000000000000", available: 1 }],
      },
    ])
      expect(
        (await app.inject({ method: "POST", url: "/v1/workspace", headers, payload })).statusCode,
      ).toBe(400);
    expect(
      (await app.inject({ method: "POST", url: "/v1/morph", headers, payload: input })).statusCode,
    ).toBe(400);
    const frames: GenerationFrame[] = [];
    await generationClient(port, sessionToken, "workspace")(
      input,
      new AbortController().signal,
      async (f) => {
        frames.push(f);
      },
    );
    expect(frames.at(-1)).toMatchObject({
      state: "completed",
      program:
        'root = Stack([SourceSection(1,[Paragraph("e1")]),SourceSection(2,[Paragraph("e3")])])',
    });
    program = 'root = Stack([SourceSection(1, [Paragraph("e3")])])';
    await expect(
      generationClient(port, sessionToken, "workspace")(
        { ...input, generationId: crypto.randomUUID() },
        new AbortController().signal,
        async () => {},
      ),
    ).rejects.toMatchObject({ code: "generation.invalid" });
  } finally {
    await app.close();
  }
});

test("Morph and workspaces share the seven rerun claims and retain rejected plans privately", async ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), "morph-p14fc-api-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const earlier = [
    [".p8-budget", 3],
    [".p9-budget", 11],
    [".p10-budget", 3],
    [".p12-budget", 7],
    [".p12v-budget", 3],
    [".p13-budget", 2],
    [".p14-budget", 7],
    [".p14d-budget", 6],
    [".p14f-budget", 21],
    [".p14fc-budget", 9],
    [".p14fr-budget", 6],
    [".p14g-budget", 7],
  ] as const;
  for (const [name, count] of earlier) {
    mkdirSync(join(root, name));
    for (let n = 1; n <= count; n++) writeFileSync(join(root, name, String(n)), "", { flag: "wx" });
  }
  mkdirSync(join(root, ".p14h-budget"));
  const dir = join(root, ".p14h-budget");
  const claims: number[] = [];
  const rejected = JSON.stringify({ ...draft, groups: [{ role: "topic", evidence: ["e99"] }] });
  let first = true;
  vi.mocked(gateway).mockReturnValue(async () => {
    claims.push(readdirSync(dir).length);
    const text = first ? rejected : JSON.stringify(draft);
    first = false;
    return { text, finish: "stop", usage: null };
  });
  vi.mocked(streamingGateway).mockReturnValue(async (_m, _p, _s, delta) => {
    claims.push(readdirSync(dir).length);
    delta('root=Stack([Paragraph("e1")])');
    return null;
  });
  async function run(route: "morph" | "workspace", flags: Partial<ApiEnvironment>) {
    const sessionToken = crypto.randomUUID();
    const config = { ...loadConfig({ env: {}, gatewayKey: "fixture" }), ...flags };
    const app = buildServer({ sessionToken, config, devEnvFile: join(root, ".env.local") });
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    try {
      const input =
        route === "workspace" ? await fixture("Orchid flowers", 2, "flowers", 2) : await fixture();
      await generationClient(Number(new URL(url).port), sessionToken, route)(
        { ...input, collections: [] },
        new AbortController().signal,
        async () => {},
      );
    } finally {
      await app.close();
    }
  }
  // Earlier phase flags no longer dispatch.
  await expect(run("morph", { MORPH_P12_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  await expect(run("morph", { MORPH_P12V_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  expect(claims).toEqual([]);
  await expect(run("morph", { MORPH_P13_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  // AD-51 supersedes AD-50: the P14 flag no longer dispatches either.
  await expect(run("morph", { MORPH_P14_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  // AD-53 supersedes AD-51: the P14D flag no longer dispatches either.
  await expect(run("morph", { MORPH_P14D_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  // AD-54 supersedes AD-53: neither does the P14F flag.
  await expect(run("morph", { MORPH_P14F_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  // AD-55 supersedes AD-54: neither does the correction flag.
  await expect(run("morph", { MORPH_P14FC_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  // AD-57 supersedes AD-55: neither does the rerun flag.
  await expect(run("morph", { MORPH_P14FR_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  // AD-59 supersedes AD-57: neither does the P14G flag.
  await expect(run("morph", { MORPH_P14G_AUTHORIZED: "yes" })).rejects.toBeTruthy();
  expect(claims).toEqual([]);
  const authorized = { MORPH_P14H_AUTHORIZED: "yes" } as const;
  // Start with five previous attempts, leaving room for an analysis, its repair and a generation.
  for (let n = 1; n <= 5; n++) writeFileSync(join(dir, String(n)), "", { flag: "wx" });
  await run("morph", authorized);
  await expect(run("workspace", authorized)).rejects.toMatchObject({
    code: "gateway.budget_exhausted",
  });
  expect(claims).toEqual([6, 7, 8]);
  expect(readdirSync(dir)).toHaveLength(8);
  for (const [name, count] of earlier) expect(readdirSync(join(root, name))).toHaveLength(count);
  // The rejected response is retained once, readable only by the user, with its reasons.
  const diagnostics = join(root, ".planning-diagnostics");
  expect(statSync(diagnostics).mode & 0o777).toBe(0o700);
  const file = join(diagnostics, "rejections.jsonl");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const lines = readFileSync(file, "utf8").trim().split("\n");
  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0] ?? "")).toMatchObject({
    code: "analysis.invalid_evidence",
    text: rejected,
    reasons: [{ kind: "unknown-alias", path: "groups.0.evidence.0" }],
  });
  expect(lines[0]).not.toContain("fixture");
});

test("a packaged build given a benchmark ledger spends its restart-safe claims, never an in-memory allowance", async ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), "morph-p14fc-packaged-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, ".p14h-budget");
  mkdirSync(dir);
  const calls: number[] = [];
  vi.mocked(gateway).mockReturnValue(async () => {
    calls.push(readdirSync(dir).length);
    return { text: JSON.stringify(draft), finish: "stop", usage: null };
  });
  vi.mocked(streamingGateway).mockReturnValue(async (_m, _p, _s, delta) => {
    calls.push(readdirSync(dir).length);
    delta('root=Stack([Paragraph("e1")])');
    return null;
  });
  // Packaged: no development env file, a key from secure storage, the operator's ledger.
  async function run() {
    const sessionToken = crypto.randomUUID();
    const config = loadConfig({ env: {}, gatewayKey: "fixture" });
    const app = buildServer({ sessionToken, config, benchmarkLedger: root });
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    try {
      const health = await app.inject({
        url: "/v1/health",
        headers: { authorization: `Bearer ${sessionToken}` },
      });
      expect(health.json()).toMatchObject({
        generationPaused: false,
        workspacePaused: false,
        accounting: "ledger",
      });
      await generationClient(Number(new URL(url).port), sessionToken, "morph")(
        { ...(await fixture()), collections: [] },
        new AbortController().signal,
        async () => {},
      );
    } finally {
      await app.close();
    }
  }
  // Earlier ledgers missing: refused before any Gateway call, and nothing is claimed.
  await expect(run()).rejects.toMatchObject({ code: "gateway.budget_exhausted" });
  expect(calls).toEqual([]);
  for (const [name, count] of [
    [".p8-budget", 3],
    [".p9-budget", 11],
    [".p10-budget", 3],
    [".p12-budget", 7],
    [".p12v-budget", 3],
    [".p13-budget", 2],
    [".p14-budget", 7],
    [".p14d-budget", 6],
    [".p14f-budget", 21],
    [".p14fc-budget", 9],
    [".p14fr-budget", 6],
    [".p14g-budget", 7],
  ] as const) {
    mkdirSync(join(root, name));
    for (let n = 1; n <= count; n++) writeFileSync(join(root, name, String(n)), "", { flag: "wx" });
  }
  // Two earlier P14H attempts leave room for exactly three Morph workflows.
  for (const n of ["1", "2"]) writeFileSync(join(dir, n), "", { flag: "wx" });
  for (let n = 0; n < 3; n++) await run();
  await expect(run()).rejects.toMatchObject({ code: "gateway.budget_exhausted" });
  expect(calls).toEqual([3, 4, 5, 6, 7, 8]);
  expect(readdirSync(dir)).toHaveLength(8);
});

test("cancelling during streaming aborts the upstream request promptly (P13-04)", async () => {
  const sessionToken = crypto.randomUUID();
  const controller = new AbortController();
  vi.mocked(gateway).mockReturnValue(async () => ({
    text: JSON.stringify(draft),
    finish: "stop",
    usage: null,
  }));
  let cancelledAt = 0;
  let upstreamAt = 0;
  vi.mocked(streamingGateway).mockReturnValue(async (_m, _p, signal, delta) => {
    delta('root = Stack([Heading("e1")])\n');
    // A stream that never ends on its own: only cancellation releases it.
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => {
        upstreamAt = performance.now();
        resolve();
      }),
    );
    throw signal.reason;
  });
  const app = buildServer({ config: loadConfig({ env: {}, gatewayKey: "fixture" }), sessionToken });
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  try {
    const pending = generationClient(Number(new URL(base).port), sessionToken)(
      { ...(await fixture()), collections: [] },
      controller.signal,
      async (frame) => {
        if (frame.state === "streaming" && !cancelledAt) {
          cancelledAt = performance.now();
          controller.abort();
        }
      },
    );
    await expect(pending).rejects.toBeDefined();
    const clientMs = performance.now() - cancelledAt;
    await vi.waitFor(() => expect(upstreamAt).toBeGreaterThan(0));
    const upstreamMs = upstreamAt - cancelledAt;
    console.info("cancellation", JSON.stringify({ clientMs, upstreamMs }));
    expect(clientMs).toBeLessThan(250);
    expect(upstreamMs).toBeLessThan(250);
  } finally {
    controller.abort();
    await app.close();
  }
});

test("a plan v2 with media and a v3 program pass API, main review and the candidate benchmark end to end", async () => {
  const local = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (new URL(url).hostname !== "127.0.0.1") throw new Error("External request in loopback test");
    return local(url, init);
  });
  const sessionToken = crypto.randomUUID();
  const input = {
    ...(await fixture(
      "Orchids grow 30 cm tall",
      1,
      "orchids: growth, and why it matters",
      3,
      0,
      2,
    )),
    collections: [],
  };
  const requirements = input.pack.requirements ?? [];
  vi.mocked(gateway).mockReturnValue(async () => ({
    text: JSON.stringify({
      ...draft,
      pattern: "explainer",
      primary: ["e1"],
      stages: ["e2", "e3"],
      media: ["m1", "m2"],
      coverage: requirements.map((r, i) => ({
        requirement: r.id,
        status: i ? "unsupported" : "supported",
        evidence: i ? [] : ["e1"],
      })),
    }),
    finish: "stop",
    usage: null,
  }));
  const programs = {
    "google/gemini-4-hydrogen-free":
      'root = Stack([hero, steps, cover])\nhero = Hero("Orchid Growth", "Orchids grow about 30 cm tall.", ["e1"], "m1")\nsteps = Process("How they grow", [Step("Early growth", "Orchids grow tall.", ["e2"], "m2"), Step("Later growth", "Orchids grow 30 cm.", ["e3"])])\ncover = Coverage()',
    "google/gemini-4-neon-free":
      'root = Stack([a])\na = Explorer("Orchid growth", [Topic("Height", "Orchids grow 30 cm tall.", ["e1"], "m1"), Topic("Form", "Orchids grow tall.", ["e2"])])',
  } as Record<string, string>;
  vi.mocked(streamingGateway).mockReturnValue(async (model, _messages, _signal, delta) => {
    delta(programs[model] ?? "");
    return { prompt: 1, completion: 1, total: 2 };
  });
  // The primary is explicit since AD-54 made Neon the default; the candidate is the other model.
  const config = {
    ...loadConfig({ env: {}, gatewayKey: "fixture" }),
    MORPH_GENERATION_MODEL: "google/gemini-4-hydrogen-free" as const,
    MORPH_P14D_CANDIDATE: "google/gemini-4-neon-free" as const,
  };
  const app = buildServer({ config, sessionToken });
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const frames: GenerationFrame[] = [];
  try {
    await generationClient(Number(new URL(base).port), sessionToken)(
      input,
      new AbortController().signal,
      async (f) => {
        frames.push(f);
      },
    );
    const review = frames.find((f) => f.state === "review");
    expect(review?.state === "review" && review.plan.intent.media).toEqual(["m1", "m2"]);
    const done = frames.at(-1);
    if (done?.state !== "completed") throw new Error("Expected completion");
    expect(done.program).toContain('Hero("Orchid Growth"');
    expect(done.benchmark?.program).toContain("Explorer(");
    expect(done.benchmark?.model).toBe("google/gemini-4-neon-free");
  } finally {
    await app.close();
  }
});
