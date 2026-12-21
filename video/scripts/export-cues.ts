import { writeFileSync, mkdirSync } from "node:fs";
import { films } from "../src/films.ts";

mkdirSync("out/cues", { recursive: true });
for (const f of Object.values(films)) {
  writeFileSync(`out/cues/${f.id}.json`, JSON.stringify({ id: f.id, dur: f.dur, music: f.music, cues: f.cues }, null, 1));
  console.log(f.id, f.dur.toFixed(2), "s,", f.scenes.length, "scenes,", f.cues.length, "cues");
}
