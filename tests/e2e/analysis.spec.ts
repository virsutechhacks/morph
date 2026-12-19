import { createServer } from "node:http";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { fixture } from "../../packages/ai-orchestrator/test/fixture";
import { startFixtureServer } from "../fixtures/server";
import { desktopDir, launch, snapshot, views } from "./helpers";

// Test-only loopback peer. Exercise the compiled main-process SSE reader with a held
// inference response, without provider credentials or any network path to Gateway.
test("navigation and tab switching finish while semantic inference is pending", async () => {
  const input = await fixture();
  const { app, page } = await launch();
  const fx = await startFixtureServer();
  let pending = false;
  const peer = createServer((request, response) => {
    if (request.url !== "/v1/analysis") return response.writeHead(404).end();
    request.resume();
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write(
      `data: ${JSON.stringify({ state: "analyzing", generationId: input.generationId, requestId: input.pack.requestId, metrics: null })}\n\n`,
    );
    pending = true;
    response.once("close", () => {
      pending = false;
    });
  });
  try {
    await new Promise<void>((resolve) => peer.listen(0, "127.0.0.1", resolve));
    const address = peer.address();
    if (!address || typeof address === "string") throw new Error("Missing fixture port");
    await page.getByTestId("new-tab-input").fill(`${fx.origin}/b`);
    await page.getByTestId("new-tab-input").press("Enter");
    await expect.poll(async () => (await views(app)).attached[0]?.url).toBe(`${fx.origin}/b`);
    const result = app.evaluate(
      async (_electron, { entry, port, input }) => {
        const load = process.getBuiltinModule("node:module").createRequire(entry);
        const { analysisClient } = load(
          entry,
        ) as typeof import("../../apps/desktop/src/analysis-client");
        const stop = new AbortController();
        const cancel = () => stop.abort();
        process.once("morph-test-stop", cancel);
        try {
          await analysisClient(port, "fixture")(
            input,
            stop.signal,
            () => performance.mark("test.analysis.pending"),
            async () => {
              throw new Error("Unexpected repair");
            },
          );
          return false;
        } catch (error) {
          if (!stop.signal.aborted) throw error;
          return true;
        } finally {
          process.removeListener("morph-test-stop", cancel);
        }
      },
      { entry: join(desktopDir, "dist/analysis-client.js"), port: address.port, input },
    );
    await expect
      .poll(() => app.evaluate(() => performance.getEntriesByName("test.analysis.pending").length))
      .toBe(1);
    const first = (await snapshot(page)).spaces[0]?.activeTabId;
    if (!first) throw new Error("No original tab");
    const start = performance.now();
    await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      `${fx.origin}/a`,
    );
    await expect.poll(async () => (await views(app)).attached[0]?.url).toBe(`${fx.origin}/a`);
    await page.evaluate(
      (tabId) => window.morph?.browser.execute({ type: "tab.select", tabId }),
      first,
    );
    await expect.poll(async () => (await snapshot(page)).spaces[0]?.activeTabId).toBe(first);
    expect(pending).toBe(true);
    const cancelAt = performance.now();
    await app.evaluate(() => Reflect.apply(process.emit, process, ["morph-test-stop"]));
    expect(await result).toBe(true);
    await expect.poll(() => pending).toBe(false);
    console.info({
      navigationAndSwitchMs: Math.round(cancelAt - start),
      abortAndDisconnectMs: Math.round(performance.now() - cancelAt),
    });
  } finally {
    peer.closeAllConnections();
    peer.close();
    await app.close();
    await fx.close();
  }
});
