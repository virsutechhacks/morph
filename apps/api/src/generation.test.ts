import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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

import type { GenerationFrame } from "@morph/contracts";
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

test("P9 analysis, generation and repair share the same pre-dispatch claims across API restarts", async ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), "morph-c29-api-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, ".p9-budget");
  for (const path of [dir, join(root, ".p8-budget")]) {
    mkdirSync(path);
    for (const slot of path === dir
      ? ["1", "2", "3", "4", "5", "6", "7", "8", "9"]
      : ["1", "2", "3"])
      writeFileSync(join(path, slot), "", { flag: "wx" });
  }
  const claims: number[] = [];
  vi.mocked(gateway).mockReturnValue(async () => {
    claims.push(readdirSync(dir).length);
    return { text: JSON.stringify(draft), finish: "stop", usage: null };
  });
  vi.mocked(streamingGateway).mockReturnValue(async (_m, _p, _s, delta) => {
    claims.push(readdirSync(dir).length);
    delta(claims.length === 2 ? "invalid" : 'root=Stack([Paragraph("e1")])');
    return null;
  });
  async function run() {
    const sessionToken = crypto.randomUUID();
    const config = loadConfig({ env: {}, gatewayKey: "fixture" });
    config.MORPH_P9_AUTHORIZED = "yes";
    const app = buildServer({ sessionToken, config, devEnvFile: join(root, ".env.local") });
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    const client = generationClient(Number(new URL(url).port), sessionToken);
    try {
      await client(
        { ...(await fixture()), collections: [] },
        new AbortController().signal,
        async () => {},
      );
    } finally {
      await app.close();
    }
  }
  await run();
  await expect(run()).rejects.toMatchObject({ code: "gateway.budget_exhausted" });
  expect(claims).toEqual([10, 11, 12]);
});

test("workspace streams validate every source and its own pause flag", async () => {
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
    config: { ...config, MORPH_P9_AUTHORIZED: "yes" },
    devEnvFile: "unused",
  });
  const input = { ...(await fixture("Orchid flowers", 2, "flowers", 2)), collections: [] };
  try {
    const health = (await paused.inject({ method: "GET", url: "/v1/health", headers })).json();
    expect(health).toMatchObject({ generationPaused: false, workspacePaused: true });
    expect(
      (await paused.inject({ method: "POST", url: "/v1/workspace", headers, payload: input }))
        .statusCode,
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

test("P10 claims require the recorded P8 and P9 ledgers and stop at three", async ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), "morph-p10-api-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, count] of [
    [".p8-budget", 3],
    [".p9-budget", 11],
    [".p10-budget", 0],
  ] as const) {
    mkdirSync(join(root, name));
    for (let n = 1; n <= count; n++) writeFileSync(join(root, name, String(n)), "", { flag: "wx" });
  }
  const dir = join(root, ".p10-budget");
  const claims: number[] = [];
  vi.mocked(gateway).mockReturnValue(async () => {
    claims.push(readdirSync(dir).length);
    return { text: JSON.stringify(draft), finish: "stop", usage: null };
  });
  vi.mocked(streamingGateway).mockReturnValue(async (_m, _p, _s, delta) => {
    claims.push(readdirSync(dir).length);
    delta('root=Stack([Paragraph("e1")])');
    return null;
  });
  async function run() {
    const sessionToken = crypto.randomUUID();
    const config = loadConfig({ env: {}, gatewayKey: "fixture" });
    config.MORPH_P10_AUTHORIZED = "yes";
    const app = buildServer({ sessionToken, config, devEnvFile: join(root, ".env.local") });
    const url = await app.listen({ host: "127.0.0.1", port: 0 });
    try {
      await generationClient(Number(new URL(url).port), sessionToken, "workspace")(
        { ...(await fixture("Orchid flowers", 2, "flowers", 2)), collections: [] },
        new AbortController().signal,
        async () => {},
      );
    } finally {
      await app.close();
    }
  }
  await run();
  await expect(run()).rejects.toMatchObject({ code: "gateway.budget_exhausted" });
  expect(claims).toEqual([1, 2, 3]);
  expect(readdirSync(join(root, ".p9-budget"))).toHaveLength(11);
});
