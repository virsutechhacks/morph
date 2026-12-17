import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

/**
 * Atomic, owner-only JSON file (AD-34 interim persistence). Reads return raw parsed JSON or null;
 * callers validate with Zod and fall back safely. Corrupt files are kept aside, not deleted.
 */
export class JsonFile {
  constructor(readonly path: string) {}

  read(): unknown {
    if (!existsSync(this.path)) return null;
    try {
      return JSON.parse(readFileSync(this.path, "utf8")) as unknown;
    } catch {
      this.quarantine();
      return null;
    }
  }

  write(value: unknown): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
    renameSync(tmp, this.path);
  }

  quarantine(): void {
    try {
      renameSync(this.path, `${this.path}.corrupt`);
    } catch {
      // Nothing to keep aside.
    }
  }
}
