import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { type CredentialStatus, MorphError } from "@morph/contracts";

export type CredentialLookup =
  | { status: "available"; key: string }
  | { status: "missing" }
  | { status: "secure_storage_unavailable" };

/** The part of Electron safeStorage the store needs. */
export interface SecureStorage {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
  /** Linux only: "basic_text" means no real secret store, which MORPH refuses. */
  getSelectedStorageBackend?(): string;
}

const unavailable = () =>
  new MorphError({
    code: "credentials.missing",
    source: "desktop",
    retryable: false,
    message:
      "Secure storage is unavailable on this system, so MORPH cannot save a key. Browsing still works; Morph and workspaces stay off.",
  });

/**
 * The user's own OpenUI Gateway key (AD-09, AD-47). It is stored only encrypted with Electron
 * safeStorage, in an owner-only file in the profile, and handed only to the managed backend.
 * Every operation returns status, never the key. Without secure storage nothing is written:
 * there is no plaintext fallback.
 */
export class CredentialStore {
  constructor(
    private readonly storage: SecureStorage,
    private readonly file: string,
    private readonly packaged: boolean,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  private secure(): boolean {
    if (!this.storage.isEncryptionAvailable()) return false;
    if (this.platform === "linux")
      return (this.storage.getSelectedStorageBackend?.() ?? "basic_text") !== "basic_text";
    return true;
  }

  status(): CredentialStatus {
    return {
      secureStorage: this.secure() ? "available" : "unavailable",
      stored: existsSync(this.file),
      packaged: this.packaged,
    };
  }

  /** Decrypts the saved key for the backend hand-off. A missing file never touches the keychain. */
  read(): CredentialLookup {
    if (!existsSync(this.file)) return { status: "missing" };
    if (!this.secure()) return { status: "secure_storage_unavailable" };
    try {
      const key = this.storage.decryptString(readFileSync(this.file));
      return key.length > 0 ? { status: "available", key } : { status: "missing" };
    } catch {
      return { status: "missing" };
    }
  }

  /** Replaces any saved key. The encrypted value is verified before it replaces the old file. */
  save(key: string): CredentialStatus {
    if (!this.secure()) throw unavailable();
    const encrypted = this.storage.encryptString(key);
    if (encrypted.includes(Buffer.from(key)) || this.storage.decryptString(encrypted) !== key)
      throw unavailable();
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, encrypted, { mode: 0o600, flag: "w" });
    renameSync(tmp, this.file);
    return this.status();
  }

  remove(): CredentialStatus {
    rmSync(this.file, { force: true });
    rmSync(`${this.file}.tmp`, { force: true });
    return this.status();
  }
}
