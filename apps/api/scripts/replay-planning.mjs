// AD-48: replays retained planning rejections offline against the current validator. No network.
// AD-49: `--clear` removes every retained record and the directory once the diagnosis is done.
// Usage: pnpm --filter @morph/api run replay:planning [--text | --clear]
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { explain } from "@morph/ai-orchestrator";

const directory = join(import.meta.dirname, "..", ".planning-diagnostics");
const file = join(directory, "rejections.jsonl");
if (process.argv.includes("--clear")) {
  rmSync(directory, { recursive: true, force: true });
  console.log("Retained planning rejections removed.");
  process.exit(0);
}
let lines;
try {
  lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
} catch {
  console.log("No retained planning rejections.");
  process.exit(0);
}
for (const [i, line] of lines.entries()) {
  const record = JSON.parse(line);
  const now = explain(record.text, record.context);
  console.log(
    `#${i + 1} ${record.at} attempt ${record.attempt} ${record.code} · ${record.characters} chars · finish ${record.finish}`,
  );
  console.log(
    `  sources ${record.context.sources} · ids ${Object.keys(record.context.aliases).length}`,
  );
  for (const r of record.reasons) console.log(`  recorded ${r.kind} at ${r.path}: ${r.detail}`);
  console.log(
    now.length
      ? `  current validator rejects (${now.length} reasons)`
      : "  current validator accepts",
  );
  if (process.argv.includes("--text")) console.log(record.text);
}
