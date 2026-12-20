import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { fixture } from "../test/fixture.js";
import { Budget, SemanticService } from "./index.js";

function setup(cleanup: (fn: () => void) => void) {
  const dir = mkdtempSync(join(tmpdir(), "morph-c29-"));
  cleanup(() => rmSync(dir, { recursive: true, force: true }));
  const p8 = join(dir, ".p8-budget"),
    p9 = join(dir, ".p9-budget");
  for (const path of [p8, p9]) {
    mkdirSync(path);
    for (const claim of path === p9 ? ["1", "2", "3", "4", "5", "6", "7", "8"] : ["1", "2", "3"])
      writeFileSync(join(path, claim), "", { flag: "wx" });
  }
  return { p8, p9, restart: () => new Budget(p9, "p9") };
}

test("independent processes racing for four P9 slots cannot spend the reserve", async ({
  onTestFinished,
}) => {
  const { p8, p9, restart } = setup(onTestFinished);
  const module = new URL("../dist/usage.js", import.meta.url).href;
  const run = () =>
    promisify(execFile)(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
    import { Budget } from ${JSON.stringify(module)};
    try { console.log(new Budget(process.argv[1],"p9").claim()); }
    catch (error) { if (error.code !== "gateway.budget_exhausted") throw error; console.log("blocked"); }
  `,
        p9,
      ],
      { env: {} },
    );
  const results = await Promise.all(Array.from({ length: 8 }, run));
  expect(results.map((r) => r.stdout.trim()).sort()).toEqual([
    "10",
    "11",
    "12",
    "9",
    ...Array(4).fill("blocked"),
  ]);
  expect(restart().consumed).toBe(12);
  expect(() => restart().claim()).toThrow();
  expect(readdirSync(p8).sort()).toEqual(["1", "2", "3"]);
  for (const file of readdirSync(p9)) expect(statSync(join(p9, file)).size).toBe(0);
});

test("reserve before dispatch, keep failed attempts and refusals across restarts", async ({
  onTestFinished,
}) => {
  const { p9, restart } = setup(onTestFinished);
  let reserved = false;
  const service = new SemanticService({
    budget: restart(),
    model: "google/gemini-3.6-flash-free",
    transport: async () => {
      reserved = statSync(join(p9, "9")).size === 0;
      throw new Error("Offline fixture");
    },
  });
  const result = await service.run(
    await fixture(),
    new AbortController().signal,
    () => {},
    async () => {},
  );
  expect(result.state).toBe("failed");
  expect(reserved).toBe(true);
  expect(restart().consumed).toBe(9);
  restart().stop();
  expect(() => restart().claim()).toThrow();
  expect(restart().consumed).toBe(9);
});

test("reject missing, inconsistent or changed prior claims", ({ onTestFinished }) => {
  const { p8, p9, restart } = setup(onTestFinished);
  expect(() => new Budget(join(p9, "missing"), "p9").claim()).toThrow();
  writeFileSync(join(p9, "10"), "");
  expect(() => restart().claim()).toThrow();
  writeFileSync(join(p9, "9"), "");
  writeFileSync(join(p8, "4"), "");
  expect(() => restart().claim()).toThrow();
});
test("P10 allows three attempts only while the P8 and P9 ledgers are exactly as recorded", ({
  onTestFinished,
}) => {
  const { p8, p9 } = setup(onTestFinished);
  const p10 = join(p9, "..", ".p10-budget");
  const ledger = () => new Budget(p10, "p10");
  expect(() => ledger().claim()).toThrow();
  mkdirSync(p10, { mode: 0o700 });
  expect(() => ledger().claim()).toThrow();
  for (const claim of ["9", "10", "11"]) writeFileSync(join(p9, claim), "", { flag: "wx" });
  expect(ledger().claim()).toBe(1);
  writeFileSync(join(p8, "4"), "", { flag: "wx" });
  expect(() => ledger().claim()).toThrow();
  rmSync(join(p8, "4"));
  writeFileSync(join(p9, "12"), "", { flag: "wx" });
  expect(() => ledger().claim()).toThrow();
  rmSync(join(p9, "12"));
  expect([ledger().claim(), ledger().claim()]).toEqual([2, 3]);
  expect(() => ledger().claim()).toThrow();
  expect(ledger().consumed).toBe(3);
  expect(readdirSync(p9)).toHaveLength(11);
});

test("P12 allows seven attempts only while the P8, P9 and P10 ledgers are exactly as recorded", ({
  onTestFinished,
}) => {
  const { p8, p9 } = setup(onTestFinished);
  for (const claim of ["9", "10", "11"]) writeFileSync(join(p9, claim), "", { flag: "wx" });
  const p10 = join(p9, "..", ".p10-budget");
  const p12 = join(p9, "..", ".p12-budget");
  const ledger = () => new Budget(p12, "p12");
  mkdirSync(p12, { mode: 0o700 });
  // The P10 ledger must hold claims 1-3 before any P12 claim.
  expect(() => ledger().claim()).toThrow();
  mkdirSync(p10, { mode: 0o700 });
  for (const claim of ["1", "2"]) writeFileSync(join(p10, claim), "", { flag: "wx" });
  expect(() => ledger().claim()).toThrow();
  writeFileSync(join(p10, "3"), "", { flag: "wx" });
  expect(ledger().claim()).toBe(1);
  writeFileSync(join(p9, "12"), "", { flag: "wx" });
  expect(() => ledger().claim()).toThrow();
  rmSync(join(p9, "12"));
  writeFileSync(join(p8, "4"), "", { flag: "wx" });
  expect(() => ledger().claim()).toThrow();
  rmSync(join(p8, "4"));
  writeFileSync(join(p10, "4"), "", { flag: "wx" });
  expect(() => ledger().claim()).toThrow();
  rmSync(join(p10, "4"));
  // A survivor of a restart continues the count; claims 2-7 then exhaust the allocation.
  expect(Array.from({ length: 6 }, () => ledger().claim())).toEqual([2, 3, 4, 5, 6, 7]);
  expect(() => ledger().claim()).toThrow();
  expect(ledger().consumed).toBe(7);
  // 3 + 11 + 3 + 7 = 24 of 25 combined: the reserve stays unclaimed.
  expect(readdirSync(p8).length + readdirSync(p9).length + readdirSync(p10).length + 7).toBe(24);
});

test("a P12 stop marker survives a restart", ({ onTestFinished }) => {
  const { p9 } = setup(onTestFinished);
  for (const claim of ["9", "10", "11"]) writeFileSync(join(p9, claim), "", { flag: "wx" });
  const p10 = join(p9, "..", ".p10-budget");
  const p12 = join(p9, "..", ".p12-budget");
  mkdirSync(p10, { mode: 0o700 });
  for (const claim of ["1", "2", "3"]) writeFileSync(join(p10, claim), "", { flag: "wx" });
  mkdirSync(p12, { mode: 0o700 });
  const first = new Budget(p12, "p12");
  expect(first.claim()).toBe(1);
  first.stop();
  expect(() => new Budget(p12, "p12").claim()).toThrow();
  expect(new Budget(p12, "p12").consumed).toBe(1);
});

test("P12 verification allows three attempts only after P12 claims 1-7", ({ onTestFinished }) => {
  const { p8, p9 } = setup(onTestFinished);
  for (const claim of ["9", "10", "11"]) writeFileSync(join(p9, claim), "", { flag: "wx" });
  const p10 = join(p9, "..", ".p10-budget");
  const p12 = join(p9, "..", ".p12-budget");
  const p12v = join(p9, "..", ".p12v-budget");
  const ledger = () => new Budget(p12v, "p12v");
  mkdirSync(p10, { mode: 0o700 });
  for (const claim of ["1", "2", "3"]) writeFileSync(join(p10, claim), "", { flag: "wx" });
  mkdirSync(p12, { mode: 0o700 });
  mkdirSync(p12v, { mode: 0o700 });
  for (const claim of ["1", "2", "3", "4", "5", "6"])
    writeFileSync(join(p12, claim), "", { flag: "wx" });
  // Six P12 claims are not the recorded seven.
  expect(() => ledger().claim()).toThrow();
  writeFileSync(join(p12, "7"), "", { flag: "wx" });
  expect(ledger().claim()).toBe(1);
  writeFileSync(join(p12, "stop"), "", { flag: "wx" });
  // The earlier ledgers are checked by their numbered claims only.
  rmSync(join(p12, "stop"));
  expect([ledger().claim(), ledger().claim()]).toEqual([2, 3]);
  expect(() => ledger().claim()).toThrow();
  // 3 + 11 + 3 + 7 + 3 = 27 of 28 combined: the reserve stays unclaimed.
  const total = [p8, p9, p10, p12, p12v].reduce((n, d) => n + readdirSync(d).length, 0);
  expect(total).toBe(27);
});

test("P13 allows three attempts only after P12 verification claims 1-3", ({ onTestFinished }) => {
  const { p8, p9 } = setup(onTestFinished);
  for (const claim of ["9", "10", "11"]) writeFileSync(join(p9, claim), "", { flag: "wx" });
  const dirs = {
    p10: [join(p9, "..", ".p10-budget"), 3],
    p12: [join(p9, "..", ".p12-budget"), 7],
    p12v: [join(p9, "..", ".p12v-budget"), 2],
  } as const;
  for (const [dir, count] of Object.values(dirs)) {
    mkdirSync(dir, { mode: 0o700 });
    for (let n = 1; n <= count; n++) writeFileSync(join(dir, String(n)), "", { flag: "wx" });
  }
  const p13 = join(p9, "..", ".p13-budget");
  const ledger = () => new Budget(p13, "p13");
  // The P13 ledger must already exist, and two verification claims are not the recorded three.
  expect(() => ledger().claim()).toThrow();
  mkdirSync(p13, { mode: 0o700 });
  expect(() => ledger().claim()).toThrow();
  writeFileSync(join(dirs.p12v[0], "3"), "", { flag: "wx" });
  expect([ledger().claim(), ledger().claim(), ledger().claim()]).toEqual([1, 2, 3]);
  expect(() => ledger().claim()).toThrow();
  // 3 + 11 + 3 + 7 + 3 + 3 = 30 of 31 combined: the reserve stays unclaimed.
  const all = [p8, p9, dirs.p10[0], dirs.p12[0], dirs.p12v[0], p13];
  expect(all.reduce((n, d) => n + readdirSync(d).length, 0)).toBe(30);
});

test("P14D allows six attempts only after all 36 earlier claims, keeping the 43rd in reserve", ({
  onTestFinished,
}) => {
  const { p8, p9 } = setup(onTestFinished);
  for (const claim of ["9", "10", "11"]) writeFileSync(join(p9, claim), "", { flag: "wx" });
  const dirs = {
    p10: [join(p9, "..", ".p10-budget"), 3],
    p12: [join(p9, "..", ".p12-budget"), 7],
    p12v: [join(p9, "..", ".p12v-budget"), 3],
    p13: [join(p9, "..", ".p13-budget"), 2],
    p14: [join(p9, "..", ".p14-budget"), 6],
  } as const;
  for (const [dir, count] of Object.values(dirs)) {
    mkdirSync(dir, { mode: 0o700 });
    for (let n = 1; n <= count; n++) writeFileSync(join(dir, String(n)), "", { flag: "wx" });
  }
  const p14d = join(p9, "..", ".p14d-budget");
  const ledger = () => new Budget(p14d, "p14d");
  expect(() => ledger().claim()).toThrow(); // The P14D ledger must be provisioned.
  mkdirSync(p14d, { mode: 0o700 });
  expect(() => ledger().claim()).toThrow(); // Six P14 claims are not the recorded seven.
  writeFileSync(join(dirs.p14[0], "7"), "", { flag: "wx" });
  expect(Array.from({ length: 6 }, () => ledger().claim())).toEqual([1, 2, 3, 4, 5, 6]);
  expect(() => ledger().claim()).toThrow();
  // 3 + 11 + 3 + 7 + 3 + 2 + 7 + 6 = 42 of 43 combined: the reserve stays unclaimed.
  const all = [p8, p9, ...Object.values(dirs).map(([d]) => d), p14d];
  expect(all.reduce((n, d) => n + readdirSync(d).length, 0)).toBe(42);
  // AD-53: 22 P14F claims after exactly six P14D claims, under a combined ceiling of 65.
  const p14f = join(p9, "..", ".p14f-budget");
  const next = () => new Budget(p14f, "p14f");
  expect(() => next().claim()).toThrow(); // The P14F ledger must be provisioned.
  mkdirSync(p14f, { mode: 0o700 });
  expect(Array.from({ length: 22 }, () => next().claim())).toEqual(
    Array.from({ length: 22 }, (_, i) => i + 1),
  );
  expect(() => next().claim()).toThrow();
  expect(next().consumed).toBe(22);
  // 42 + 22 = 64 of 65 combined: the 65th attempt stays the protected reserve.
  expect([...all, p14f].reduce((n, d) => n + readdirSync(d).length, 0)).toBe(64);
  // AD-54: the correction ledger requires P14F exactly as recorded (21 claims, the 22nd closed).
  const p14fc = join(p9, "..", ".p14fc-budget");
  const fix = () => new Budget(p14fc, "p14fc");
  mkdirSync(p14fc, { mode: 0o700 });
  expect(() => fix().claim()).toThrow(); // 22 P14F claims are not the recorded 21.
  rmSync(join(p14f, "22"));
  expect(Array.from({ length: 9 }, () => fix().claim())).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(() => fix().claim()).toThrow();
  // 63 + 9 = 72 of 73 combined: the 73rd attempt stays the protected reserve.
  expect([...all, p14f, p14fc].reduce((n, d) => n + readdirSync(d).length, 0)).toBe(72);
  // AD-55: seven rerun claims after exactly nine correction claims, under a ceiling of 80.
  const p14fr = join(p9, "..", ".p14fr-budget");
  const again = () => new Budget(p14fr, "p14fr");
  mkdirSync(p14fr, { mode: 0o700 });
  expect(Array.from({ length: 7 }, () => again().claim())).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(() => again().claim()).toThrow();
  expect([...all, p14f, p14fc, p14fr].reduce((n, d) => n + readdirSync(d).length, 0)).toBe(79);
  // AD-57: eight P14G claims after the rerun ledger closed at exactly six, under a ceiling of 87.
  const p14g = join(p9, "..", ".p14g-budget");
  const live = () => new Budget(p14g, "p14g");
  mkdirSync(p14g, { mode: 0o700 });
  expect(() => live().claim()).toThrow(); // Seven rerun claims are not the recorded six.
  rmSync(join(p14fr, "7"));
  expect(Array.from({ length: 8 }, () => live().claim())).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(() => live().claim()).toThrow();
  // 78 + 8 = 86 of 87 combined: the 87th attempt stays the protected reserve.
  const every = [...all, p14f, p14fc, p14fr, p14g];
  expect(every.reduce((n, d) => n + readdirSync(d).length, 0)).toBe(86);
  // AD-59: eight P14H claims after the P14G ledger closed at exactly seven, under a ceiling of 94.
  const p14h = join(p9, "..", ".p14h-budget");
  const accept = () => new Budget(p14h, "p14h");
  mkdirSync(p14h, { mode: 0o700 });
  expect(() => accept().claim()).toThrow(); // Eight P14G claims are not the recorded seven.
  rmSync(join(p14g, "8"));
  expect(Array.from({ length: 8 }, () => accept().claim())).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(() => accept().claim()).toThrow();
  // 85 + 8 = 93 of 94 combined: the 94th attempt stays the protected reserve.
  expect([...every, p14h].reduce((n, d) => n + readdirSync(d).length, 0)).toBe(93);
});
