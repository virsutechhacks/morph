import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: true } }));
const { benchmarkLedger } = await import("./paths.js");

test("a packaged benchmark ledger must be a real absolute directory holding the P14 ledger", ({
  onTestFinished,
}) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "morph-ledger-")));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  // Without a .p14-budget directory the build keeps its in-memory allowance.
  expect(benchmarkLedger(root, true)).toBeUndefined();
  mkdirSync(join(root, ".p14-budget"));
  expect(benchmarkLedger(root, true)).toBe(root);
  // Development builds, relative paths, missing values and symbolic links are ignored.
  expect(benchmarkLedger(root, false)).toBeUndefined();
  expect(benchmarkLedger("relative/ledger", true)).toBeUndefined();
  expect(benchmarkLedger("", true)).toBeUndefined();
  expect(benchmarkLedger(undefined, true)).toBeUndefined();
  const link = join(root, "..", `${root.split("/").at(-1)}-link`);
  symlinkSync(root, link);
  onTestFinished(() => rmSync(link, { force: true }));
  expect(benchmarkLedger(link, true)).toBeUndefined();
  // A file where the ledger should be is not a ledger.
  const other = join(root, "file");
  writeFileSync(other, "");
  expect(benchmarkLedger(other, true)).toBeUndefined();
});
