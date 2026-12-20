import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LocalCollection, MorphEvent } from "@morph/contracts";
import { expect, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { clickMenu, launch, snapshot } from "./helpers";
import { exerciseQueries, measureMorph } from "./morph-measure";

// Offline Phase 12 checks (AD-47). No Gateway request is possible: development dispatch is
// paused without MORPH_P14_AUTHORIZED, and Chromium traffic is confined to loopback.
const fakeKey = "test-key-not-a-real-credential-0001";

test("API connection saves, replaces and removes a key with status only", async () => {
  const { app, page, userData } = await launch();
  try {
    await clickMenu(app, "settings");
    await page.getByRole("button", { name: "API connection" }).click();
    const panel = page.getByTestId("api-connection");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("credential-stored")).toHaveText("None");
    expect(await page.evaluate(() => window.morph?.credential.status())).toEqual({
      ok: true,
      value: { secureStorage: "available", stored: false, packaged: false },
    });
    // A malformed key is refused without echoing it.
    await panel.getByPlaceholder("Paste your key").fill("short key");
    await panel.getByRole("button", { name: "Save key" }).click();
    await expect(panel.getByRole("alert")).toContainText("does not look like a Gateway key");
    await expect(panel.getByRole("alert")).not.toContainText("short key");
    await expect(panel.getByPlaceholder("Paste your key")).toHaveValue("");
    // Save: the field clears at once and only status comes back.
    await panel.getByPlaceholder("Paste your key").fill(fakeKey);
    await panel.getByRole("button", { name: "Save key" }).click();
    await expect(page.getByTestId("credential-stored")).toHaveText(
      "Saved, encrypted with the system keychain",
    );
    await expect(panel.getByPlaceholder("Paste your key")).toHaveValue("");
    const html = await page.content();
    expect(html).not.toContain(fakeKey);
    const stored = readFileSync(join(userData, "gateway-credential.bin"));
    expect(stored.includes(Buffer.from(fakeKey))).toBe(false);
    expect(readdirSync(userData).filter((f) => f.startsWith("gateway-credential"))).toEqual([
      "gateway-credential.bin",
    ]);
    // The running API received the change; a development env-file key keeps precedence.
    const health = await page.evaluate(async () => {
      const state = await window.morph?.api.getState();
      return state?.ok && state.value.state === "ready" ? state.value.health : null;
    });
    expect(JSON.stringify(health)).not.toContain(fakeKey);
    expect(health?.credentialSource).toMatch(/^(development|secure-storage)$/);
    expect(health?.gatewayCredential).toBe("configured");
    // Replace, then remove.
    await panel.getByPlaceholder("Paste your key").fill(`${fakeKey}-2`);
    await panel.getByRole("button", { name: "Replace key" }).click();
    await expect(panel.getByRole("status")).toContainText("Key saved");
    await panel.getByRole("button", { name: "Remove key" }).click();
    await expect(page.getByTestId("credential-stored")).toHaveText("None");
    expect(readdirSync(userData).some((f) => f.startsWith("gateway-credential"))).toBe(false);
  } finally {
    await app.close();
  }
});

test("Auto Morph is off by default and turns on only after the informed acknowledgement", async () => {
  const { app, page, userData } = await launch();
  try {
    expect(await page.evaluate(() => window.morph?.autoMorph.get())).toEqual({
      ok: true,
      value: { enabled: false, sites: [] },
    });
    await clickMenu(app, "settings");
    // Auto Morph lives in Settings › Morph (P14E).
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    const section = page.getByTestId("auto-morph-settings");
    await expect(section).toContainText("Off. Pages open as they are");
    await section.getByRole("switch", { name: "Auto Morph" }).click();
    const turnOn = section.getByRole("button", { name: "Turn on" });
    await expect(turnOn).toBeDisabled();
    await expect(section).toContainText("Signed-in, private and sensitive pages are never sent.");
    // Cancelling leaves it off.
    await section.getByRole("button", { name: "Cancel" }).click();
    expect(await page.evaluate(() => window.morph?.autoMorph.get())).toMatchObject({
      value: { enabled: false },
    });
    await section.getByRole("switch", { name: "Auto Morph" }).click();
    await section.getByLabel("I understand").check();
    await turnOn.click();
    await expect(section).toContainText("No sites yet");
    expect(JSON.parse(readFileSync(join(userData, "preferences.json"), "utf8")).autoMorph).toEqual({
      enabled: true,
      sites: [],
    });
    // Sites come from a live eligible document in main, never from a renderer-supplied origin.
    const forged = await page.evaluate(() =>
      window.morph?.autoMorph.command({
        type: "allow",
        tabId: "tab_forged",
        pageInstanceId: 1,
        navigationEpoch: 0,
        objective: "x",
      }),
    );
    expect(forged).toMatchObject({ ok: false, error: { message: "The tab changed. Try again." } });
    const invalid = await page.evaluate(() =>
      window.morph?.autoMorph.command({
        type: "remove",
        origin: "http://example.com",
      } as never),
    );
    expect(invalid).toMatchObject({ ok: false, error: { code: "ipc.invalid_payload" } });
    await section.getByRole("switch", { name: "Auto Morph" }).click();
    await expect(section).toContainText("Off.");
    expect(
      JSON.parse(readFileSync(join(userData, "preferences.json"), "utf8")).autoMorph.enabled,
    ).toBe(false);
  } finally {
    await app.close();
  }
});

test("a collection renders every captured member locally, counts what was sent and inspects members", async () => {
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    const url = `${fx.origin}/capture/records`;
    await page.getByTestId("new-tab-input").fill(url);
    await page.getByTestId("new-tab-input").press("Enter");
    await expect
      .poll(async () => (await snapshot(page)).tabs.find((t) => t.url === url)?.lifecycle)
      .toBe("ready");
    const tab = (await snapshot(page)).tabs.find((t) => t.url === url);
    if (!tab) throw new Error("Missing tab");
    const pack = await page.evaluate(
      async (req) => {
        await window.morph?.capture.page(req);
        const status = await window.morph?.context.status();
        const key = status?.ok && status.value.snapshots[0]?.key;
        if (!key) throw new Error("Missing capture");
        const data = await window.morph?.context.inspect({ objective: "stories", sources: [key] });
        if (!data?.ok) throw new Error("Missing context");
        return data.value.pack;
      },
      { tabId: tab.id, pageInstanceId: tab.pageInstanceId },
    );
    const anchor = pack.records.find((r) => r.reference.unit !== "block");
    if (!anchor) throw new Error("Missing record container");
    const members = pack.records
      .filter((r) => r.reference.blockId === anchor.reference.blockId)
      .map(({ lexical, headingMatches, rank, score, ...evidence }) => evidence);
    // One member stays local only: the count line separates it from what was sent.
    const sent = { ...pack, records: pack.records.filter((r) => r !== pack.records.at(-1)) };
    const collection: LocalCollection = {
      alias: "c1",
      key: pack.sources[0]?.key as LocalCollection["key"],
      host: anchor.reference.blockId,
      records: members as LocalCollection["records"],
      limited: false,
    };
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    const surface = page.getByTestId("morph-view");
    const finish = await measureMorph(page, tab.id);
    const base = {
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
      navigationEpoch: tab.navigationEpoch,
      generationId: crypto.randomUUID(),
      captureRevision: pack.sources[0]?.key.captureRevision ?? 1,
      library: "morph-v4" as const,
      message: "",
    };
    const send = (frame: MorphEvent) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("morph:progress", data),
        frame,
      );
    await send({ ...base, sequence: 1, state: "capturing" });
    await send({
      ...base,
      sequence: 2,
      state: "generating",
      pack: sent,
      collections: [collection],
    });
    await send({
      ...base,
      sequence: 3,
      state: "completed",
      program: 'root = Stack([Grid([Search(),RecordFilter(),RecordSort()]),RecordList(["c1"])])',
    });
    const rows = surface.locator(".mu-RecordList .mu-cite");
    await expect(rows).toHaveCount(members.length);
    const lastSent = pack.records.at(-1)?.reference.blockId === anchor.reference.blockId;
    await expect(surface.locator(".mu-count")).toHaveText(
      `${members.length} captured records · ${members.length - (lastSent ? 1 : 0)} sent to the model`,
    );
    await rows.first().click();
    await expect(surface.getByLabel("Source inspection").locator("article small")).toContainText(
      "#1 ·",
    );
    const report = await finish();
    expect(report.sourceMatches).toBe(true);
    expect(report.citations).toBe(members.length);
    await surface.getByLabel("Close sources").click();
    const checks = await exerciseQueries(surface, report.linked);
    expect(checks.rows).toBe(members.length);
    expect(Object.values(checks)).not.toContain(false);
  } finally {
    await app.close();
    await fx.close();
  }
});
