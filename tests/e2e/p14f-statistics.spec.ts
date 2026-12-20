import type { LocalCollection, MorphEvent } from "@morph/contracts";
import { expect, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { launch, snapshot } from "./helpers";

/**
 * P14F corrections, offline in the real application: a validated program that names collection
 * statistics renders values the renderer computes over every captured record, never from the
 * records sent to the model, and sampled cards state their scope. No Gateway request is possible.
 */
test("statistics and rankings are computed locally over the whole captured collection", async () => {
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
    // A numeric column of the collection, found from a member's own typed field.
    const scoreField = anchor.fields.findIndex(
      (f) => f.value?.type === "quantity" || f.value?.type === "number",
    );
    expect(scoreField).toBeGreaterThanOrEqual(0);
    const points = members.map((m) => m.fields[scoreField]?.value?.number ?? Number.NaN);
    const valid = points.filter((n) => Number.isFinite(n));
    const max = Math.max(...valid);
    const top = [...valid].sort((a, b) => b - a).slice(0, 3);
    // Two members are featured as cards; the model never sees the others.
    const index = (r: (typeof pack.records)[number]) => pack.records.indexOf(r) + 1;
    const first = pack.records.filter((r) => r.reference.blockId === anchor.reference.blockId);
    const [a, b] = first;
    if (!a || !b) throw new Error("Missing members");
    const field = `e${index(a)}.${scoreField}`;
    const collection: LocalCollection = {
      alias: "c1",
      key: pack.sources[0]?.key as LocalCollection["key"],
      host: anchor.reference.blockId,
      records: members as LocalCollection["records"],
      limited: false,
    };
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    const surface = page.getByTestId("morph-view");
    const base = {
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
      navigationEpoch: tab.navigationEpoch,
      generationId: crypto.randomUUID(),
      captureRevision: pack.sources[0]?.key.captureRevision ?? 1,
      library: "morph-v6" as const,
      message: "",
    };
    const send = (frame: MorphEvent) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("morph:progress", data),
        frame,
      );
    await send({ ...base, sequence: 1, state: "capturing" });
    await send({ ...base, sequence: 2, state: "generating", pack, collections: [collection] });
    await send({
      ...base,
      sequence: 3,
      state: "completed",
      program: `root = Stack([Cards("Featured stories",[Topic("First story","A story from the captured page.",["e${index(a)}"]),Topic("Second story","Another story from the captured page.",["e${index(b)}"])]),Grid([Stat("Highest score","c1","max","${field}"),Stat("Stories","c1","count")]),Ranking("Most points","c1","${field}","highest",3)])`,
    });
    // Values are computed over every captured member, including those never sent.
    const stats = surface.locator(".mu-stat");
    await expect(stats).toHaveCount(2);
    await expect(stats.first().locator(".mu-stat-value")).toHaveText(new RegExp(`^${max}\\b`));
    await expect(stats.nth(1).locator(".mu-stat-value")).toHaveText(String(members.length));
    await expect(stats.first()).toContainText(`of the ${valid.length} items Morph read`);
    const ranked = surface.locator(".mu-ranking li .mu-ranking-value");
    await expect(ranked).toHaveText(top.map((n) => new RegExp(`^${n}\\b`)));
    // The featured cards say they are a sample of the collection.
    await expect(surface.locator(".mu-cards .mu-scope")).toHaveText(
      `A sample of 2 of the ${members.length} records Morph read.`,
    );
  } finally {
    await app.close();
    await fx.close();
  }
});
