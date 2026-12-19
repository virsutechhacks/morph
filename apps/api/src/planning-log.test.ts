import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PlanningRejection } from "@morph/ai-orchestrator";
import { expect, test } from "vitest";
import { planningLog } from "./planning-log.js";

const record = (attempt: number): PlanningRejection => ({
  at: new Date(0).toISOString(),
  model: "google/gemini-3.6-flash-free",
  promptVersion: "semantic-v2",
  attempt,
  repairOf: null,
  code: "analysis.invalid_output",
  finish: "stop",
  characters: 2,
  text: "{}",
  context: { sources: 1, aliases: { e1: 1 }, collections: [] },
  reasons: [],
});

test("retained rejections are owner-only, capped and removable (AD-48, AD-49)", ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), "morph-planning-log-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, ".planning-diagnostics");
  const log = planningLog(directory, 3);
  for (let n = 1; n <= 5; n++) log(record(n));
  const file = join(directory, "rejections.jsonl");
  expect(statSync(directory).mode & 0o777).toBe(0o700);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  // Past the bound nothing more is written: the first three are kept, later ones dropped.
  const lines = readFileSync(file, "utf8").trim().split("\n");
  expect(lines.map((l) => (JSON.parse(l) as PlanningRejection).attempt)).toEqual([1, 2, 3]);
  // Removal leaves nothing behind; a later authorized benchmark starts a fresh, restricted log.
  rmSync(directory, { recursive: true, force: true });
  expect(() => statSync(directory)).toThrow();
  log(record(6));
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(1);
});
