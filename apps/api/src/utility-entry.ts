// Entry point for the Electron utility process (apps/desktop owns its lifecycle, AD-08).
import {
  type ApiReadyMessage,
  apiBootstrapMessageSchema,
  apiCredentialMessageSchema,
} from "@morph/contracts";
import { loadConfig } from "./config.js";
import { GatewayCredential } from "./credential.js";
import { buildServer } from "./server.js";

interface ParentPort {
  on(event: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: ApiReadyMessage): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!parentPort) {
  throw new Error("@morph/api utility entry must be started by Electron utilityProcess.fork");
}
const port: ParentPort = parentPort;

let started = false;
let credential: GatewayCredential | null = null;
port.on("message", (event) => {
  if (started) {
    // Main replaces or removes the secure-storage key. Nothing is echoed or logged.
    const message = apiCredentialMessageSchema.safeParse(event.data);
    if (message.success && credential) {
      credential.replace(message.data.gatewayKey);
      port.postMessage({ type: "credential-applied" });
    }
    return;
  }
  const bootstrap = apiBootstrapMessageSchema.safeParse(event.data);
  if (!bootstrap.success) {
    port.postMessage({ type: "fatal", reason: "Invalid bootstrap message" });
    return;
  }
  started = true;
  const { sessionToken, gatewayKey, devEnvFile, benchmarkLedger } = bootstrap.data;
  void start(sessionToken, gatewayKey, devEnvFile, benchmarkLedger);
});

async function start(
  sessionToken: string,
  gatewayKey?: string,
  devEnvFile?: string,
  benchmarkLedger?: string,
): Promise<void> {
  try {
    const config = loadConfig({
      env: {
        MORPH_P14_AUTHORIZED: process.env.MORPH_P14_AUTHORIZED,
        MORPH_P14D_AUTHORIZED: process.env.MORPH_P14D_AUTHORIZED,
        MORPH_P14D_GENERATION_MODEL: process.env.MORPH_P14D_GENERATION_MODEL,
        MORPH_P14D_CANDIDATE: process.env.MORPH_P14D_CANDIDATE,
        MORPH_P14F_AUTHORIZED: process.env.MORPH_P14F_AUTHORIZED,
        MORPH_P14F_GENERATION_MODEL: process.env.MORPH_P14F_GENERATION_MODEL,
        MORPH_P14FC_AUTHORIZED: process.env.MORPH_P14FC_AUTHORIZED,
        MORPH_P14FR_AUTHORIZED: process.env.MORPH_P14FR_AUTHORIZED,
        MORPH_P14G_AUTHORIZED: process.env.MORPH_P14G_AUTHORIZED,
        MORPH_P14H_AUTHORIZED: process.env.MORPH_P14H_AUTHORIZED,
      },
      devEnvFile,
    });
    credential = new GatewayCredential(config.THESYS_API_KEY, gatewayKey);
    const app = buildServer({ sessionToken, config, devEnvFile, benchmarkLedger, credential });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("Unexpected listen address");
    port.postMessage({ type: "listening", port: address.port });
    const shutdown = () => void app.close().finally(() => process.exit(0));
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  } catch {
    const reason = "API failed to start. Check backend configuration.";
    port.postMessage({ type: "fatal", reason });
  }
}
