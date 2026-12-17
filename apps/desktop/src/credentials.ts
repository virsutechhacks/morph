import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { app, safeStorage } from "electron";

export type CredentialLookup =
  | { status: "available"; key: string }
  | { status: "missing" }
  | { status: "secure_storage_unavailable" };

const credentialFile = () => join(app.getPath("userData"), "gateway-credential.bin");

/**
 * Reads the user-provided Gateway key for packaged builds (AD-09). The key is only ever
 * stored encrypted with Electron safeStorage. If secure storage is unavailable we fail
 * safe: no plaintext fallback, AI features stay disabled, browsing is unaffected.
 * Writing a key is part of the Settings task (S05); this foundation only reads.
 */
export function readGatewayCredential(): CredentialLookup {
  if (!safeStorage.isEncryptionAvailable()) return { status: "secure_storage_unavailable" };
  if (!existsSync(credentialFile())) return { status: "missing" };
  try {
    const key = safeStorage.decryptString(readFileSync(credentialFile()));
    return key.length > 0 ? { status: "available", key } : { status: "missing" };
  } catch {
    return { status: "missing" };
  }
}
