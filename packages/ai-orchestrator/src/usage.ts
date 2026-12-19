import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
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

// Only six exclusive empty claims and a sticky refusal marker. An interrupted call stays charged.
export class Budget {
  #stopped = false;
  constructor(private readonly directory: string) {}
  #files() {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const names = readdirSync(this.directory);
    if (names.some((n) => !/^([1-6]|stop)$/.test(n)))
      throw failure("gateway.budget_exhausted", "Cannot verify the benchmark budget.");
    return names;
  }
  get consumed() {
    return this.#files().filter((n) => n !== "stop").length;
  }
  claim() {
    const names = this.#files();
    if (!this.#stopped && !names.includes("stop")) {
      for (let n = 1; n <= 6; n++) {
        if (names.includes(String(n))) continue;
        try {
          writeFileSync(join(this.directory, String(n)), "", { flag: "wx", mode: 0o600 });
          return n;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      }
    }
    throw failure("gateway.budget_exhausted", "The Phase 8 benchmark is stopped or exhausted.");
  }
  stop() {
    this.#stopped = true;
    try {
      writeFileSync(join(this.directory, "stop"), "", { flag: "wx", mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}
