import type { SnapshotKey } from "@morph/contracts";
import { expect, type Page, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { clickMenu, launch, snapshot } from "./helpers";

async function status(page: Page) {
  const result = await page.evaluate(() => window.morph?.context.status());
  if (!result?.ok) throw new Error(result?.error.code ?? "Missing context bridge");
  return result.value;
}
const inspect = (page: Page, sources: SnapshotKey[], objective: string) =>
  page.evaluate((request) => window.morph?.context.inspect(request), { sources, objective });

test("FTS5 and context are bound to selected captures, revisions, navigation and tab lifetime", async () => {
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    const capture = async (path: string) => {
      await clickMenu(app, "new-tab");
      await page.getByTestId("palette-input").fill(`${fx.origin}/capture/${path}`);
      await page.getByTestId("palette-input").press("Enter");
      await expect
        .poll(async () => (await snapshot(page)).tabs.find((t) => t.url?.endsWith(path))?.lifecycle)
        .toBe("ready");
      const tab = (await snapshot(page)).tabs.find((t) => t.url?.endsWith(path));
      if (!tab) throw new Error("Missing tab");
      const result = await page.evaluate((req) => window.morph?.capture.page(req), {
        tabId: tab.id,
        pageInstanceId: tab.pageInstanceId,
      });
      if (!result?.ok || result.value.status !== "captured") throw new Error("Capture failed");
      const db = await status(page);
      expect(db.fts5).toBe(true);
      const key = db.snapshots.find((s) => s.key.tabId === tab.id)?.key;
      if (!key) throw new Error("Missing snapshot");
      return key;
    };
    const a = await capture("article"),
      b = await capture("records");
    await clickMenu(app, "graph-inspector");
    const inspector = page.getByTestId("context-inspector");
    await expect(inspector).toContainText("FTS5");
    await inspector.locator("summary").first().click();
    await expect(inspector.getByRole("checkbox", { name: /Capture Records/ })).toBeChecked();
    await inspector.getByRole("checkbox", { name: /Capture Article/ }).check();
    await inspector.getByLabel("Objective").fill("Shadow Graphite");
    await inspector.getByRole("button", { name: "Build context" }).click();
    await expect(inspector.getByTestId("ranked-records")).toContainText("Graphite Notebook");
    await expect(inspector.getByTestId("ranked-records")).toContainText("Shadow DOM");
    await expect(inspector).toContainText("24,000");
    const analysis = inspector.getByRole("region", { name: "Semantic analysis" });
    await expect(analysis).toContainText("may use request data for training");
    await expect(analysis.getByRole("button", { name: "Analyze selection" })).toBeDisabled();
    await expect(analysis).toContainText(/google\/gemini-.*-free/);
    await expect(inspector).toContainText(a.snapshotId);
    await inspector.getByRole("checkbox", { name: /Capture Article/ }).uncheck();
    await inspector.getByRole("button", { name: "Build context" }).click();
    await expect(inspector.getByTestId("ranked-records")).toContainText("Graphite Notebook");
    await page.evaluate((req) => window.morph?.capture.page(req), {
      tabId: a.tabId,
      pageInstanceId: a.pageInstanceId,
    });
    await expect(inspector).not.toContainText(a.snapshotId);
    await expect(inspector.getByTestId("ranked-records")).toContainText("Graphite Notebook");
    const updated = (await status(page)).snapshots.find((s) => s.key.tabId === a.tabId);
    if (!updated) throw new Error("Updated snapshot missing");
    await clickMenu(app, "graph-inspector");
    const single = await inspect(page, [updated.key], "Shadow DOM previous instructions Graphite");
    if (!single?.ok) throw new Error(single?.error.code);
    expect(
      single.value.pack.records.some(
        (r) => r.reference.unit === "table-row" && r.text.includes("Shadow DOM"),
      ),
    ).toBe(true);
    expect(single.value.pack.records.some((r) => r.instructionLike)).toBe(true);
    expect(JSON.stringify(single.value)).not.toContain("Graphite Notebook");
    const rejected = await page.evaluate(
      ({ key, pack }) =>
        window.morph?.analysis.start({
          generationId: crypto.randomUUID(),
          consent: true,
          requestId: pack.requestId,
          context: { objective: pack.objective, sources: [key] },
        }),
      { key: updated.key, pack: single.value.pack },
    );
    expect(rejected).toMatchObject({
      ok: true,
      value: { state: "failed", error: { code: "analysis.ineligible" } },
    });
    const both = await inspect(page, [updated.key, b], "Shadow Graphite");
    if (!both?.ok) throw new Error(both?.error.code);
    expect(
      both.value.pack.records.some(
        (r) => r.reference.unit === "record" && r.text.includes("Graphite Notebook"),
      ),
    ).toBe(true);
    expect(new Set(both.value.pack.records.map((r) => r.reference.tabId)).size).toBe(2);
    await page.evaluate((req) => window.morph?.capture.page(req), {
      tabId: b.tabId,
      pageInstanceId: b.pageInstanceId,
    });
    expect(await inspect(page, [b], "Graphite")).toMatchObject({
      ok: false,
      error: { code: "capture.stale" },
    });
    const field = page.getByTestId("address-field");
    await field.click();
    await field.fill(`${fx.origin}/a`);
    await field.press("Enter");
    await expect
      .poll(async () => (await status(page)).snapshots.map((s) => s.key))
      .toEqual([updated.key]);
    await page.evaluate(
      (tabId) => window.morph?.browser.execute({ type: "tab.close", tabId }),
      a.tabId,
    );
    expect((await status(page)).snapshots).toHaveLength(0);
  } finally {
    await app.close();
    await fx.close();
  }
});
