// Entry point for the Electron utility process (apps/desktop owns its lifecycle, AD-08).
import { type ApiReadyMessage, apiBootstrapMessageSchema } from "@morph/contracts";
import { loadConfig } from "./config.js";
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
port.on("message", (event) => {
  if (started) return;
  const bootstrap = apiBootstrapMessageSchema.safeParse(event.data);
  if (!bootstrap.success) {
    port.postMessage({ type: "fatal", reason: "Invalid bootstrap message" });
    return;
  }
  started = true;
  void start(bootstrap.data.sessionToken, bootstrap.data.gatewayKey, bootstrap.data.devEnvFile);
});

async function start(
  sessionToken: string,
  gatewayKey?: string,
  devEnvFile?: string,
): Promise<void> {
  try {
    const config = loadConfig({ env: process.env, gatewayKey, devEnvFile });
    const app = buildServer({ sessionToken, config });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("Unexpected listen address");
    port.postMessage({ type: "listening", port: address.port });
    const shutdown = () => void app.close().finally(() => process.exit(0));
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "API failed to start";
    port.postMessage({ type: "fatal", reason });
  }
}
