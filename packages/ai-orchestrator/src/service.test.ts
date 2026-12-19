import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { draft, fixture } from "../test/fixture.js";
import { Budget, gateway, SemanticService, type Transport } from "./index.js";

const model = "google/gemini-3.6-flash-free";
const good = {
  finish: "stop" as const,
  text: JSON.stringify(draft),
  usage: { prompt: 20, completion: 10, total: 30 },
};
const dirs: string[] = [];
function directory() {
  const dir = mkdtempSync(join(tmpdir(), "morph-p8-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const setup = (transport: Transport, dir = directory(), timeoutMs = 5000) =>
  new SemanticService({ transport, model, budget: new Budget(dir), timeoutMs });
const run = (
  service: SemanticService,
  input: Awaited<ReturnType<typeof fixture>>,
  signal = new AbortController().signal,
  confirm = async () => {},
) => service.run(input, signal, () => {}, confirm);

test("cache rebinds only matching plans and never stores raw responses", async () => {
  const transport = vi.fn(async () => good);
  const service = setup(transport);
  const input = await fixture();
  expect(await run(service, input)).toMatchObject({
    state: "completed",
    metrics: { cache: "miss", attempts: 1, evidence: "verified", usage: [good.usage] },
  });
  const generationId = crypto.randomUUID();
  expect(await run(service, { ...input, generationId })).toMatchObject({
    plan: { generationId },
    metrics: { cache: "hit", attempts: 0, usage: [] },
  });
  await run(service, await fixture());
  await run(service, await fixture("New evidence", 2));
  expect(transport).toHaveBeenCalledTimes(3);
});
test.each([
  { text: "{" },
  { text: "{}" },
  { finish: "length" as const },
  { text: JSON.stringify({ ...draft, groups: [{ role: "topic", evidence: ["e99"] }] }) },
])("one bounded repair with fresh eligibility and no raw echo", async (patch) => {
  const transport = vi.fn(async () => good).mockResolvedValueOnce({ ...good, ...patch });
  const confirm = vi.fn(async () => {});
  const result = await run(setup(transport), await fixture(), undefined, confirm);
  expect(result).toMatchObject({
    state: "completed",
    metrics: { attempts: 2, consumed: 2, usage: [good.usage, good.usage] },
  });
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenCalledTimes(2);
});
test("repeated invented ids fail, unsupported responses and revoked repair do not retry", async () => {
  const input = await fixture();
  const transport = vi.fn(async () => ({
    ...good,
    text: JSON.stringify({ ...draft, groups: [{ role: "entity", evidence: ["e666"] }] }),
  }));
  expect(await run(setup(transport), input)).toMatchObject({
    state: "failed",
    error: { code: "analysis.invalid_evidence" },
    metrics: { evidence: "invalid", attempts: 2 },
  });
  expect(
    await run(setup(transport), input, undefined, async () => {
      throw new Error("stale");
    }),
  ).toMatchObject({ state: "failed", metrics: { attempts: 1 } });
  expect(
    await run(
      setup(async () => ({ ...good, finish: "unsupported" })),
      input,
    ),
  ).toMatchObject({ error: { code: "analysis.unsupported" }, metrics: { attempts: 1 } });
});
test("six attempts across restarts including network failures, no data in markers", async () => {
  const dir = directory();
  const transport = vi.fn(async () => {
    throw new Error("private response");
  });
  const input = await fixture();
  for (let i = 1; i <= 6; i++)
    expect(await run(setup(transport, dir), input)).toMatchObject({
      state: "failed",
      metrics: { attempts: 1, consumed: i },
    });
  expect(await run(setup(transport, dir), input)).toMatchObject({
    error: { code: "gateway.budget_exhausted" },
  });
  expect(transport).toHaveBeenCalledTimes(6);
  expect(readdirSync(dir)).toHaveLength(6);
  for (const file of readdirSync(dir)) expect(statSync(join(dir, file)).size).toBe(0);
});
test("abort and deadline settle even if a transport ignores cancellation", async () => {
  const input = await fixture();
  const transport: Transport = () => new Promise(() => {});
  const abort = new AbortController();
  const service = setup(transport);
  const pending = run(service, input, abort.signal);
  expect(await run(service, input)).toMatchObject({ error: { code: "analysis.busy" } });
  abort.abort();
  expect(await pending).toMatchObject({ state: "cancelled", metrics: { attempts: 1 } });
  expect(await run(setup(transport, directory(), 15), input)).toMatchObject({
    error: { code: "analysis.timeout" },
  });
});
test.each([
  [429, "promotion_blocked", "gateway.promotion_blocked", true],
  [429, "limit_exceeded", "gateway.limit_exceeded", true],
  [429, "insufficient_balance", "gateway.billing_blocked", true],
  [401, "invalid_api_key", "gateway.authentication_failed", false],
  [503, "api_error", "gateway.provider_error", false],
] as const)(
  "SDK maps %s %s without retrying or reflecting secrets",
  async (status, type, code, stop) => {
    const network = vi.fn(async () =>
      Response.json({ error: { type, message: "private text" } }, { status }),
    );
    vi.stubGlobal("fetch", network);
    const dir = directory(),
      input = await fixture();
    const send = gateway("fixture");
    const result = await run(setup(send, dir), input);
    expect(result).toMatchObject({ state: "failed", error: { code }, metrics: { attempts: 1 } });
    expect(JSON.stringify(result)).not.toContain("private text");
    if (stop)
      expect(await run(setup(send, dir), input)).toMatchObject({
        error: { code: "gateway.budget_exhausted" },
      });
    expect(network).toHaveBeenCalledTimes(1);
  },
);
test("real SDK serializes ordinary Chat Completions only to Gateway and parses reported usage", async () => {
  const network = vi.fn(async (url: string, init: RequestInit) => {
    expect(String(url)).toBe("https://api.thesys.dev/v1/chat/completions");
    expect(init.redirect).toBe("error");
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual([
      "max_completion_tokens",
      "messages",
      "model",
      "stream",
    ]);
    expect(body.model).toBe(model);
    return Response.json({
      model,
      choices: [{ finish_reason: "stop", message: { content: good.text } }],
      usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
    });
  });
  vi.stubGlobal("fetch", network);
  expect(await run(setup(gateway("fixture")), await fixture())).toMatchObject({
    state: "completed",
    metrics: { usage: [good.usage] },
  });
  expect(network).toHaveBeenCalledTimes(1);
});
test("a rejected plan reaches the diagnostic hook with its exact text and precise reasons only", async () => {
  const rejected = JSON.stringify({ ...draft, groups: [{ role: "topic", evidence: ["e99"] }] });
  const transport = vi.fn(async () => good).mockResolvedValueOnce({ ...good, text: rejected });
  const records: unknown[] = [];
  const service = new SemanticService({
    transport,
    model,
    budget: new Budget(directory()),
    rejections: (record) => records.push(record),
  });
  const input = await fixture();
  expect(await run(service, input)).toMatchObject({ state: "completed" });
  expect(records).toEqual([
    expect.objectContaining({
      attempt: 1,
      repairOf: null,
      code: "analysis.invalid_evidence",
      text: rejected,
      reasons: [
        { kind: "unknown-alias", path: "groups.0.evidence.0", detail: "e99 is not a supplied id" },
      ],
    }),
  ]);
  // Identifiers only: no evidence text or objective is retained beside the response.
  const retained = JSON.stringify((records[0] as { context: unknown }).context);
  expect(retained).not.toContain(input.pack.objective);
  for (const record of input.pack.records) expect(retained).not.toContain(record.text);
  // A hook that throws never changes the outcome.
  const failing = new SemanticService({
    transport: vi.fn(async () => good).mockResolvedValueOnce({ ...good, text: "{" }),
    model,
    budget: new Budget(directory()),
    rejections: () => {
      throw new Error("disk full");
    },
  });
  expect(await run(failing, await fixture())).toMatchObject({ state: "completed" });
});

// AD-49: the live P13 run failed first on a fenced response, then on a relationship endpoint no
// group cited. A repair now names the broken rule by path and code only, never by content.
test.each([
  {
    name: "an incomplete markdown fence",
    text: `\`\`\`json\n${JSON.stringify(draft)}\n`,
    expected: "wrapped in a markdown code fence. Return the raw JSON object only.",
  },
  {
    name: "an ungrouped relationship endpoint",
    text: JSON.stringify({
      ...draft,
      relationships: [{ intent: "compare", left: draft.groups[0]?.evidence[0], right: "e2" }],
    }),
    expected: "relationships.0.right names an id that no group cites.",
  },
])(
  "a repair after $name states the broken rule without echoing content",
  async ({ text, expected }) => {
    const transport = vi
      .fn<Transport>(async () => good)
      .mockResolvedValueOnce({ ...good, text: `${text}` });
    const input = await fixture();
    const result = await run(setup(transport), input);
    expect(result).toMatchObject({ state: "completed", metrics: { attempts: 2 } });
    const repair = JSON.stringify(transport.mock.calls[1]?.[1]);
    expect(repair).toContain(expected);
    // The repair carries no more page content than the first request did.
    const first = JSON.stringify(transport.mock.calls[0]?.[1]);
    for (const record of input.pack.records)
      expect(repair.split(record.text).length).toBe(first.split(record.text).length);
  },
);
