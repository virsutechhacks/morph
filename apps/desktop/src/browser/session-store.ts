import {
  type BrowserSessionRepository,
  type PersistedSession,
  persistedSessionSchema,
} from "@morph/browser-core";
import { JsonFile } from "../json-file.js";

/** JSON implementation of the browser-session port (AD-34). Metadata only, never page content. */
export class JsonBrowserSessionRepository implements BrowserSessionRepository {
  private readonly file: JsonFile;
  constructor(path: string) {
    this.file = new JsonFile(path);
  }

  load(): PersistedSession | null {
    const raw = this.file.read();
    if (raw === null) return null;
    const parsed = persistedSessionSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    this.file.quarantine();
    return null;
  }

  save(session: PersistedSession): void {
    this.file.write(persistedSessionSchema.parse(session));
  }
}
