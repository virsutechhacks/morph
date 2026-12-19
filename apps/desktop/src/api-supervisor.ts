import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  type ApiBootstrapMessage,
  type ApiConnectionState,
  type ApiCredentialMessage,
  apiHealthSchema,
  apiReadyMessageSchema,
  type WorkspaceInput,
} from "@morph/contracts";
import { app, type UtilityProcess, utilityProcess } from "electron";
import { type Analyze, analysisClient } from "./analysis-client.js";
import type { CredentialStore } from "./credentials.js";
import { type Generate, generationClient } from "./generation-client.js";
import { benchmarkLedger, devApiEnvFile } from "./paths.js";

type Listener = (state: ApiConnectionState) => void;

/**
 * Owns the managed local API lifecycle (AD-08): spawns it in a utility process, hands it a
 * per-session random token over the parent port (never env/argv/logs), health-checks it,
 * and stops it on quit. The token and port stay in main; the renderer never sees them.
 */
export class ApiSupervisor {
  #state: ApiConnectionState = { state: "stopped", reason: "not started" };
  #child: UtilityProcess | null = null;
  #listeners = new Set<Listener>();
  #token = randomBytes(32).toString("base64url");
  #port: number | null = null;
  #applied: (() => void) | null = null;

  constructor(private readonly credentials: Pick<CredentialStore, "read">) {}

  get state(): ApiConnectionState {
    return this.#state;
  }

  onChange(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  #set(state: ApiConnectionState): void {
    this.#state = state;
    for (const l of this.#listeners) l(state);
  }

  generate: Generate = async (...args) => {
    if (!this.#port || this.#state.state !== "ready") throw new Error("API unavailable");
    return generationClient(this.#port, this.#token)(...args);
  };

  workspace: Generate<WorkspaceInput> = async (...args) => {
    if (!this.#port || this.#state.state !== "ready") throw new Error("API unavailable");
    return generationClient(this.#port, this.#token, "workspace")(...args);
  };

  analyze: Analyze = async (...args) => {
    if (!this.#port || this.#state.state !== "ready" || app.isPackaged)
      throw new Error("Analysis unavailable");
    return analysisClient(this.#port, this.#token)(...args);
  };

  start(): void {
    this.#set({ state: "starting" });
    const entry = fileURLToPath(import.meta.resolve("@morph/api/utility-entry"));
    const child = utilityProcess.fork(entry, [], { serviceName: "MORPH API", stdio: "ignore" });
    this.#child = child;

    const timeout = setTimeout(() => this.#fail("API did not start within 15 s"), 15_000);
    child.on("message", (raw: unknown) => {
      const msg = apiReadyMessageSchema.safeParse(raw);
      if (!msg.success) return;
      if (msg.data.type === "credential-applied") {
        this.#applied?.();
        return;
      }
      clearTimeout(timeout);
      if (msg.data.type === "fatal") return this.#fail(msg.data.reason);
      this.#port = msg.data.port;
      void this.#checkHealth();
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      this.#child = null;
      if (this.#state.state !== "failed")
        this.#set({ state: "stopped", reason: `exited (${code})` });
    });

    // A development env-file key keeps precedence inside the API; the stored key is the fallback.
    const credential = this.credentials.read();
    const bootstrap: ApiBootstrapMessage = { type: "bootstrap", sessionToken: this.#token };
    if (credential.status === "available") bootstrap.gatewayKey = credential.key;
    const envFile = devApiEnvFile();
    if (envFile) bootstrap.devEnvFile = envFile;
    const ledger = benchmarkLedger();
    if (ledger) bootstrap.benchmarkLedger = ledger;
    child.postMessage(bootstrap);
  }

  /**
   * Hands a replaced or removed key to the running API over the parent port (AD-47), then
   * re-checks health so the renderer sees the new status. The key never leaves main otherwise.
   */
  async applyCredential(): Promise<void> {
    const child = this.#child;
    if (!child || this.#state.state !== "ready") return;
    const lookup = this.credentials.read();
    const message: ApiCredentialMessage = { type: "credential" };
    if (lookup.status === "available") message.gatewayKey = lookup.key;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#applied = null;
        reject(new Error("The local API did not confirm the credential change."));
      }, 5_000);
      this.#applied = () => {
        clearTimeout(timer);
        this.#applied = null;
        resolve();
      };
      child.postMessage(message);
    });
    await this.#checkHealth();
  }

  async #checkHealth(): Promise<void> {
    try {
      const res = await fetch(`http://127.0.0.1:${this.#port}/v1/health`, {
        headers: { authorization: `Bearer ${this.#token}` },
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return this.#fail(`health check returned ${res.status}`);
      this.#set({ state: "ready", health: apiHealthSchema.parse(await res.json()) });
    } catch {
      this.#fail("health check failed");
    }
  }

  #fail(reason: string): void {
    this.#set({ state: "failed", reason });
    this.stop();
  }

  stop(): void {
    this.#child?.kill();
    this.#child = null;
  }
}
