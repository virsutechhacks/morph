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
test.each(["complete", "cancel", "reject"] as const)(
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
      delta('root = Stack([Heading("e1")])\n');
      return null;
    });
    const app = buildServer({
      config: loadConfig({ env: {}, gatewayKey: "fixture" }),
      sessionToken,
    });
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    const input = await fixture();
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
      (await app.inject({ method: "POST", url: "/v1/morph", headers, payload: await fixture() }))
        .statusCode,
    ).toBe(404);
  } finally {
    await app.close();
  }
});
