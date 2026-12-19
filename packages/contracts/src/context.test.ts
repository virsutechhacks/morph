import { expect, test } from "vitest";
import * as contracts from "./index.js";

const source = {
  sessionId: "853b8da7-0cd9-4ca3-ac2a-1a590ab5207a",
  snapshotId: "afcc6bea-c01e-48b5-a270-b4b23a40e542",
  captureId: `cap_${"0".repeat(32)}`,
  tabId: "tab_abcdef",
  pageInstanceId: 1,
  navigationEpoch: 0,
  captureRevision: 1,
};
test("context requests require unique explicit snapshot pins and disallow extra authority", () => {
  const schema = contracts.contextRequestSchema;
  expect(schema).toBeDefined();
  const request = { objective: "compare", sources: [source] };
  expect(schema.safeParse(request).success).toBe(true);
  for (const sources of [[], [source, source], [{ ...source, snapshotId: undefined }]])
    expect(schema.safeParse({ ...request, sources }).success).toBe(false);
  expect(schema.safeParse({ ...request, sql: "SELECT 1" }).success).toBe(false);
  expect(contracts.databaseRequestSchema.safeParse({ op: "sql", query: "SELECT 1" }).success).toBe(
    false,
  );
});
