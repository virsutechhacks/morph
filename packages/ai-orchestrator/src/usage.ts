import { lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AnalysisMetrics, AnalysisModel } from "@morph/contracts";
import { failure } from "./failure.js";

export function metrics(model: AnalysisModel): AnalysisMetrics {
  return {
    model,
    attempts: 0,
    consumed: 0,
    durationMs: 0,
    cache: "miss",
    evidence: "unchecked",
    usage: [],
    estimated: null,
  };
}

// A missing or unreadable ledger is never exact, so the claim is refused with a budget error.
const exactly = (directory: string, count: number) => {
  try {
    if (!lstatSync(directory).isDirectory()) return false;
    const names = readdirSync(directory).sort((a, b) => Number(a) - Number(b));
    return (
      names.length === count &&
      names.every((n, i) => {
        const info = lstatSync(join(directory, n));
        return n === String(i + 1) && info.isFile() && info.size === 0;
      })
    );
  } catch {
    return false;
  }
};
const isDirectory = (path: string) => {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
};
// Exclusive empty claims and a sticky refusal marker. An interrupted call stays charged.
// AD-46 raised the combined cap to 18: P8 claims 1-3, P9 claims 1-11 and three P10 attempts.
// AD-47 raises it to 25: at most seven P12 attempts shared by Morph and workspaces, and one
// protected reserve. AD-48 raises it to 28: three P12 verification attempts after P12 claims
// 1-7, and one protected reserve. AD-49 raises it to 31: three P13 attempts after P12
// verification claims 1-3, and one protected reserve. A later claim requires every earlier
// ledger exactly as recorded.
export class Budget {
  #stopped = false;
  constructor(
    private readonly directory: string,
    private readonly phase:
      | "p8"
      | "p9"
      | "p10"
      | "p12"
      | "p12v"
      | "p13"
      | "p14"
      | "p14d"
      | "p14f"
      | "p14fc"
      | "p14fr"
      | "p14g"
      | "p14h" = "p8",
  ) {}
  get limit() {
    return {
      p8: 6,
      p9: 12,
      p10: 3,
      p12: 7,
      p12v: 3,
      p13: 3,
      p14: 8,
      p14d: 6,
      p14f: 22,
      p14fc: 9,
      p14fr: 7,
      p14g: 8,
      p14h: 8,
    }[this.phase];
  }
  #files() {
    if (this.phase === "p8") mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const earlier = (name: string, count: number) =>
      exactly(join(this.directory, "..", name), count);
    // AD-50 froze 29 prior claims for P14. AD-51 freezes 36 (P14 used 7 of 8) and allows six
    // P14D claims under a ceiling of 43, leaving the 43rd attempt as the protected reserve.
    // AD-53 freezes 42 (P14D used 6 of 6) and allows 22 P14F claims under a ceiling of 65,
    // leaving the 65th attempt as the protected reserve. AD-54 freezes 63 (P14F used 21 of 22,
    // the last one closed) and allows nine correction claims under a ceiling of 73. AD-55 freezes
    // 72 and allows seven rerun claims under a ceiling of 80. AD-57 freezes 78 (the rerun ledger
    // closed at 6, its seventh claim unused) and allows eight P14G claims, combined 79-86, under a
    // ceiling of 87, leaving the 87th attempt as the protected reserve. AD-59 freezes 85 (the P14G
    // ledger closed at 7, its eighth claim unused) and allows eight P14H claims, combined 86-93,
    // under a ceiling of 94, leaving the 94th attempt as the protected reserve.
    const history = [
      ["p8", 3],
      ["p9", 11],
      ["p10", 3],
      ["p12", 7],
      ["p12v", 3],
      ["p13", 2],
      ["p14", 7],
      ["p14d", 6],
      ["p14f", 21],
      ["p14fc", 9],
      ["p14fr", 6],
      ["p14g", 7],
      ["p14h", 0],
    ] as const;
    const index = history.findIndex(([phase]) => phase === this.phase);
    if (
      index >= 2 &&
      (!isDirectory(this.directory) ||
        !history.slice(0, index).every(([phase, count]) => earlier(`.${phase}-budget`, count)))
    )
      throw failure("gateway.budget_exhausted", "Cannot verify previous claims.");
    // C29 is provisioned once. Never bootstrap a replacement ledger on restart.
    if (this.phase === "p9") {
      const previous = join(this.directory, "..", ".p8-budget");
      if (
        !lstatSync(this.directory).isDirectory() ||
        !lstatSync(previous).isDirectory() ||
        readdirSync(previous).sort().join() !== "1,2,3"
      )
        throw failure("gateway.budget_exhausted", "Cannot verify previous claims.");
    }
    const names = readdirSync(this.directory);
    if (names.some((n) => n !== "stop" && (!/^[1-9]\d?$/.test(n) || Number(n) > this.limit)))
      throw failure("gateway.budget_exhausted", "Cannot verify the benchmark budget.");
    if (this.phase !== "p8") {
      const attempts = names.filter((n) => n !== "stop").sort((a, b) => Number(a) - Number(b));
      if (
        (this.phase === "p9" && attempts.length < 8) ||
        attempts.some((n, i) => n !== String(i + 1)) ||
        names.some((n) => {
          const info = lstatSync(join(this.directory, n));
          return !info.isFile() || info.size !== 0;
        })
      )
        throw failure("gateway.budget_exhausted", "Cannot verify the phase budget.");
    }
    return names;
  }
  get consumed() {
    return this.#files().filter((n) => n !== "stop").length;
  }
  claim() {
    const names = this.#files();
    if (!this.#stopped && !names.includes("stop")) {
      for (let n = 1; n <= this.limit; n++) {
        if (names.includes(String(n))) continue;
        try {
          writeFileSync(join(this.directory, String(n)), "", {
            flag: "wx",
            mode: 0o600,
            flush: true,
          });
          if (this.phase !== "p8" && this.#files().includes("stop"))
            throw failure("gateway.budget_exhausted", "The benchmark is stopped.");
          return n;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      }
    }
    throw failure("gateway.budget_exhausted", "The benchmark is stopped or exhausted.");
  }
  stop() {
    this.#stopped = true;
    try {
      writeFileSync(join(this.directory, "stop"), "", { flag: "wx", mode: 0o600, flush: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}
