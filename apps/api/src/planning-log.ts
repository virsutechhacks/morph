import { appendFileSync, chmodSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PlanningRejection } from "@morph/ai-orchestrator";

/**
 * AD-48: rejected planning responses from authorized public benchmarks, kept for offline replay.
 * A Git-ignored directory and file readable only by the user, capped at `limit` records. Each
 * record holds the model's response, identifier-only context and the rejection reasons: never
 * the key, the objective, the request or page evidence. Never commit the file.
 */
export function planningLog(directory: string, limit = 16) {
  return (record: PlanningRejection) => {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const file = join(directory, "rejections.jsonl");
    let count = 0;
    try {
      count = readFileSync(file, "utf8").split("\n").filter(Boolean).length;
    } catch {
      count = 0;
    }
    if (count >= limit) return;
    appendFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600, flush: true });
    chmodSync(file, 0o600);
  };
}
