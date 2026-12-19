import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { CredentialStore, type SecureStorage } from "./credentials.js";

const fakeKey = "test-key-not-real-0000000000";
// Reversible stand-in for the OS keychain: never stores the plaintext bytes.
const storage = (available = true, backend?: string): SecureStorage & { calls: number } => ({
  calls: 0,
  isEncryptionAvailable() {
    this.calls++;
    return available;
  },
  encryptString: (plain) => Buffer.from(Buffer.from(plain).map((b) => b ^ 0x5a)),
  decryptString: (data) => Buffer.from(data.map((b) => b ^ 0x5a)).toString(),
  ...(backend ? { getSelectedStorageBackend: () => backend } : {}),
});
const file = () => join(mkdtempSync(join(tmpdir(), "morph-credential-")), "gateway-credential.bin");

describe("credential store (AD-47)", () => {
  test("saves encrypted and owner-only, reads back, replaces and removes with status only", () => {
    const path = file();
    const store = new CredentialStore(storage(), path, true, "darwin");
    expect(store.status()).toEqual({ secureStorage: "available", stored: false, packaged: true });
    const saved = store.save(fakeKey);
    expect(saved).toEqual({ secureStorage: "available", stored: true, packaged: true });
    expect(JSON.stringify(saved)).not.toContain(fakeKey);
    expect(readFileSync(path).includes(Buffer.from(fakeKey))).toBe(false);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(store.read()).toEqual({ status: "available", key: fakeKey });
    store.save(`${fakeKey}-replaced`);
    expect(store.read()).toEqual({ status: "available", key: `${fakeKey}-replaced` });
    expect(store.remove().stored).toBe(false);
    expect(store.read()).toEqual({ status: "missing" });
  });

  test("fails safe without secure storage: nothing is written, the reason is explained", () => {
    const path = file();
    const store = new CredentialStore(storage(false), path, true, "darwin");
    expect(() => store.save(fakeKey)).toThrow(/Secure storage is unavailable/);
    expect(store.status()).toEqual({ secureStorage: "unavailable", stored: false, packaged: true });
    writeFileSync(path, "x");
    expect(store.read()).toEqual({ status: "secure_storage_unavailable" });
  });

  test("Linux plain-text storage counts as unavailable", () => {
    const store = new CredentialStore(storage(true, "basic_text"), file(), true, "linux");
    expect(store.status().secureStorage).toBe("unavailable");
    expect(() => store.save(fakeKey)).toThrow();
    const keyring = new CredentialStore(storage(true, "gnome_libsecret"), file(), true, "linux");
    expect(keyring.save(fakeKey).stored).toBe(true);
  });

  test("refuses an encryption that leaves the plaintext readable", () => {
    const leaky: SecureStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (plain) => Buffer.from(plain),
      decryptString: (data) => data.toString(),
    };
    const path = file();
    expect(() => new CredentialStore(leaky, path, true, "darwin").save(fakeKey)).toThrow();
    expect(new CredentialStore(leaky, path, true, "darwin").status().stored).toBe(false);
  });

  test("reading with no saved key never asks the keychain", () => {
    const keychain = storage();
    expect(new CredentialStore(keychain, file(), false, "darwin").read()).toEqual({
      status: "missing",
    });
    expect(keychain.calls).toBe(0);
  });

  test("a corrupt file reads as missing", () => {
    const path = file();
    const broken: SecureStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (p) => Buffer.from(p),
      decryptString: () => {
        throw new Error("bad");
      },
    };
    writeFileSync(path, "garbage");
    expect(new CredentialStore(broken, path, true, "darwin").read()).toEqual({ status: "missing" });
  });
});
