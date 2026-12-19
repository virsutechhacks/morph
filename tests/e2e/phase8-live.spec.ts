import { isDeepStrictEqual } from "node:util";
import type { ContextPack, PageGraph, SemanticPlan } from "@morph/contracts";
import { expect, type Page, test } from "@playwright/test";
import { project } from "../../packages/ai-orchestrator/src/projection";
import { projectEvidence } from "../../packages/page-graph/src/evidence";
import { launch, snapshot } from "./helpers";

const mode = process.env.MORPH_P8_BENCHMARK;
const model = "google/gemini-3.6-flash-free";
// Distinguish a local model mismatch from a billing refusal without logging provider text.
const safeErrors = new Set([
  "Unexpected model identifier. Benchmark stopped.",
  "Unexpected billing requirement. Benchmark stopped.",
  "Free model allowance exhausted.",
  "Gateway rate or quota limit reached.",
  "Gateway rejected the credential.",
]);
const cases = [
  {
    name: "Wikipedia",
    url: "https://en.wikipedia.org/wiki/Web_browser",
    objective: "Organize the evidence about web browser functions and history.",
    topic: /browser|web/i,
  },
  {
    name: "GitHub",
    url: "https://github.com/electron/electron",
    objective: "Identify the Electron project and its desktop development resources.",
    topic: /electron|desktop/i,
  },
  {
    name: "Hacker News",
    url: "https://news.ycombinator.com/",
    objective: "Compare stories by points and comments using the available records.",
    topic: /points?|comments?/i,
  },
] as const;

// Re-project the original captured graph independently from the indexed pack and
// compare displayed values, field qualifiers and exact reference identities.
function verifyPack(pack: ContextPack, graph: PageGraph) {
  const key = pack.sources[0]?.key;
  if (!key || graph.captureId !== key.captureId) throw new Error("Unexpected capture");
  const originals = new Map(
    Array.from(projectEvidence(graph, key), (record) => [record.reference.evidenceId, record]),
  );
  for (const record of pack.records) {
    const original = originals.get(record.reference.evidenceId);
    if (
      !original ||
      !isDeepStrictEqual(record.reference, original.reference) ||
      original.text !== record.text ||
      !isDeepStrictEqual(original.fields, record.fields)
    )
      throw new Error("Indexed evidence differs from capture");
  }
}

function verify(pack: ContextPack, plan: SemanticPlan, topic: RegExp) {
  if (
    plan.requestId !== pack.requestId ||
    plan.scopeFingerprint !== pack.scopeFingerprint ||
    plan.objective !== pack.objective ||
    !isDeepStrictEqual(plan.sources, pack.sources)
  )
    throw new Error("Unexpected plan scope");
  const used = new Set(plan.intent.groups.flatMap((group) => group.evidence));
  for (const { left, right } of plan.intent.relationships)
    if (left === right || !used.has(left) || !used.has(right))
      throw new Error("Unbound relationship");
  let matched = 0,
    topical = 0;
  for (const { alias, reference, field } of plan.bindings) {
    const [index, offset] = alias.slice(1).split(".");
    const original = pack.records[Number(index) - 1];
    if (
      !used.delete(alias) ||
      !original ||
      !isDeepStrictEqual(reference, original.reference) ||
      offset !== (field === null ? undefined : String(field))
    )
      throw new Error("Evidence mismatch");
    const text = field === null ? original.text : original.fields[field]?.text;
    if (!text?.trim()) throw new Error("Missing source value");
    matched++;
    if (topic.test(text)) topical++;
  }
  if (used.size) throw new Error("Missing evidence binding");
  return {
    matched,
    topical,
    bindings: plan.bindings.length,
    groups: plan.intent.groups.length,
    presentation: plan.intent.presentation,
  };
}

async function prepare(page: Page, site: (typeof cases)[number]) {
  const opened = await page.evaluate(
    (input) => window.morph?.browser.execute({ type: "tab.create", input }),
    site.url,
  );
  if (!opened?.ok) throw new Error("Failed to open source");
  const source = async () =>
    (await snapshot(page)).tabs.find((t) => t.url === site.url && t.lifecycle === "ready");
  await expect.poll(async () => !!(await source()), { timeout: 30000 }).toBe(true);
  await page.waitForTimeout(1500);
  const tab = await source();
  if (!tab) throw new Error("Public source changed");
  const capture = await page.evaluate((req) => window.morph?.capture.page(req), {
    tabId: tab.id,
    pageInstanceId: tab.pageInstanceId,
  });
  if (!capture?.ok || capture.value.status !== "captured")
    throw new Error("Source capture refused");
  const graph = capture.value.graph;
  const status = await page.evaluate(() => window.morph?.context.status());
  if (!status?.ok) throw new Error("Index unavailable");
  const key = status.value.snapshots.find((s) => s.key.captureId === graph.captureId)?.key;
  if (!key) throw new Error("Missing pinned capture");
  const context = { objective: site.objective, sources: [key] };
  const inspected = await page.evaluate((req) => window.morph?.context.inspect(req), context);
  if (!inspected?.ok) throw new Error("Pack unavailable");
  const pack = inspected.value.pack;
  if (
    pack.sources.length !== 1 ||
    pack.sources[0]?.url !== site.url ||
    !pack.records.some((r) => site.topic.test(r.text))
  )
    throw new Error("Source or topic mismatch");
  verifyPack(pack, graph);
  const view = project(pack);
  console.info(site.name, {
    revision: key.captureRevision,
    coverage: graph.coverage.status,
    records: pack.records.length,
    truncated: pack.truncated,
    evidenceEstimate: view.evidence,
  });
  return { pack, context };
}

test("P8 public semantic benchmark", async () => {
  test.skip(
    mode !== "preflight" && mode !== "consent-live",
    "Requires separate P8 approval and public processing consent",
  );
  test.setTimeout(260000);
  if (test.info().retry || test.info().repeatEachIndex)
    throw new Error("Benchmark retries and repeats are disabled");
  const { app, page } = await launch(undefined, {}, "public");
  try {
    await expect
      .poll(async () =>
        page.evaluate(async () => {
          const state = await window.morph?.api.getState();
          return (
            state?.ok &&
            state.value.state === "ready" &&
            state.value.health.gatewayCredential === "configured" &&
            state.value.health.models.analysis === "google/gemini-3.6-flash-free"
          );
        }),
      )
      .toBe(true);
    console.info("Backend configured", model);
    for (const site of cases) {
      const { pack, context } = await prepare(page, site);
      if (mode !== "consent-live") continue;
      const generationId = crypto.randomUUID();
      const result = await page.evaluate((request) => window.morph?.analysis.start(request), {
        context,
        generationId,
        requestId: pack.requestId,
        consent: true as const,
      });
      if (!result?.ok) throw new Error(result?.error.code ?? "Bridge unavailable");
      const event = result.value;
      console.info(
        site.name,
        JSON.stringify({
          state: event.state,
          metrics: event.metrics,
          code: "error" in event ? event.error.code : undefined,
          message:
            "error" in event && safeErrors.has(event.error.message)
              ? event.error.message
              : undefined,
        }),
      );
      if (
        event.state === "failed" &&
        ["analysis.truncated", "analysis.invalid_output", "analysis.invalid_evidence"].includes(
          event.error.code,
        )
      ) {
        // Count invalid plans as failures while still measuring the other independent packs.
        expect.soft(event.state, site.name).toBe("completed");
        continue;
      }
      if (
        event.state !== "completed" ||
        event.generationId !== generationId ||
        event.metrics.model !== model ||
        event.metrics.evidence !== "verified" ||
        event.metrics.cache !== "miss"
      )
        throw new Error("Live analysis did not complete as requested");
      const grounding = verify(pack, event.plan, site.topic);
      console.info(site.name, grounding);
      expect(grounding.matched).toBeGreaterThan(0);
    }
  } finally {
    await app.close();
  }
});
