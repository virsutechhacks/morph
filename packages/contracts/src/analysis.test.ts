import { expect, test } from "vitest";
import { analysisRequestSchema, intentDraftSchema } from "./analysis.js";
import { apiEnvironmentSchema } from "./env.js";

const draft = {
  pageKind: "article",
  presentation: "overview",
  groups: [{ role: "topic", evidence: ["e1"] }],
  relationships: [],
  interactions: ["inspect-source"],
  uncertainty: [],
  unsupported: [],
};
test("plans admit only constrained interpretation and reference syntax", () => {
  expect(intentDraftSchema.parse(draft)).toEqual(draft);
  for (const patch of [
    { summary: "unverified" },
    { interactions: ["execute"] },
    { groups: [{ role: "topic", evidence: ["#selector"] }] },
    { groups: [] },
  ]) {
    expect(intentDraftSchema.safeParse({ ...draft, ...patch }).success).toBe(false);
  }
});
test("only explicit consent and pinned retrieval requests cross IPC", () => {
  const request = {
    generationId: crypto.randomUUID(),
    requestId: "0".repeat(64),
    consent: true,
    context: {
      objective: "read",
      sources: [
        {
          tabId: "tab_abcdef",
          pageInstanceId: 1,
          navigationEpoch: 1,
          captureRevision: 1,
          captureId: `cap_${"1".repeat(32)}`,
          sessionId: crypto.randomUUID(),
          snapshotId: crypto.randomUUID(),
        },
      ],
    },
  };
  expect(analysisRequestSchema.parse(request)).toEqual(request);
  for (const patch of [
    { consent: false },
    { pack: {} },
    { model: "other" },
    { context: { ...request.context, sources: [] } },
  ]) {
    expect(analysisRequestSchema.safeParse({ ...request, ...patch }).success).toBe(false);
  }
});
test("paid and unapproved free models are rejected", () => {
  for (const model of ["google/gemini-4-hydrogen", "other/unknown-free"]) {
    expect(
      apiEnvironmentSchema.safeParse({
        MORPH_ANALYSIS_MODEL: model,
        MORPH_GENERATION_MODEL: "google/gemini-4-hydrogen-free",
      }).success,
    ).toBe(false);
  }
});
