import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { MorphEvent } from "@morph/contracts";
import { expect, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { captureWindow, launch, snapshot } from "./helpers";

/**
 * Phase 14 visual audit captures (AD-50). The real application renders real captured fixture
 * evidence through the official OpenUI renderer and the registered MORPH library, in both themes:
 * loading stages, streaming, every registered component, and a failure. Programs are written here
 * to reach every component; they are labelled fixture captures, not live generations. No Gateway
 * request is made. Opt-in, because it writes screenshots: MORPH_VISUAL_AUDIT=1.
 */
test.skip(!process.env.MORPH_VISUAL_AUDIT, "set MORPH_VISUAL_AUDIT=1 to write audit screenshots");

const shots = resolve(import.meta.dirname, "../../docs/design/screenshots/p14-fixtures");

test("visual audit: loading, streaming, every component and failure in both themes", async () => {
  test.setTimeout(120_000);
  mkdirSync(shots, { recursive: true });
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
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
        const data = await window.morph?.context.inspect({
          objective: "story points products",
          sources: [key],
        });
        if (!data?.ok) throw new Error("Missing context");
        return data.value.pack;
      },
      { tabId: tab.id, pageInstanceId: tab.pageInstanceId },
    );
    const aliases = pack.records.map((_, i) => `e${i + 1}`);
    // Charts need comparable values: use the most common unit among numeric fields.
    const values = pack.records.flatMap((r, i) =>
      r.fields.flatMap((f, j) =>
        typeof f.value?.number === "number" ? [{ id: `e${i + 1}.${j}`, unit: f.value.unit }] : [],
      ),
    );
    const unit = values
      .map((v) => v.unit)
      .sort(
        (a, b) =>
          values.filter((v) => v.unit === b).length - values.filter((v) => v.unit === a).length,
      )[0];
    const numeric = values
      .filter((v) => v.unit === unit)
      .map((v) => v.id)
      .slice(0, 5);
    expect(aliases.length).toBeGreaterThanOrEqual(4);
    expect(numeric.length).toBeGreaterThanOrEqual(2);
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    await expect(page.getByTestId("morph-view")).toBeVisible();
    const base = {
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
      navigationEpoch: tab.navigationEpoch,
      generationId: crypto.randomUUID(),
      captureRevision: 1,
      library: "morph-v6" as const,
      message: "",
    };
    let sequence = 0;
    const send = (frame: Omit<MorphEvent, "sequence">) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("morph:progress", data),
        { ...frame, sequence: ++sequence } as MorphEvent,
      );
    const shoot = async (name: string) => {
      for (const theme of ["light", "dark"] as const) {
        await page.evaluate((t) => window.morph?.theme.set(t), theme);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.waitForTimeout(400); // let colour transitions settle
        expect(
          await page.locator(".mv-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
        await captureWindow(app, resolve(shots, `fixture-${name}-${theme}.png`));
      }
    };
    // Screenshots show the viewport: scroll the generated surface to reach lower components.
    const scroll = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
    const list = JSON.stringify(aliases.slice(1, 6));
    const ids = JSON.stringify(numeric);

    // Reproduce both live layout edge cases with isolated synthetic evidence.
    const excerpt =
      "Plants turn light into stored chemical energy. Pigments absorb light in specialized membranes, where reactions release oxygen.";
    const fixture = structuredClone(pack);
    const intro = fixture.records[0];
    const row = fixture.records[1];
    if (!intro || !row) throw new Error("Missing layout fixtures");
    intro.text = excerpt;
    intro.headings = ["Light and energy"];
    intro.fields = [];
    row.fields.push({
      text: "by |",
      label: "wrapper",
      labelSource: "class-name",
      url: null,
      value: null,
    });
    await send({ ...base, state: "capturing", captureRevision: 0 });
    await send({ ...base, state: "generating", pack: fixture });
    await send({
      ...base,
      state: "completed",
      program: 'root = Stack([Heading("e1"),RecordList(["e2","e3"])])',
    });
    await expect(page.locator(".mu-intro h2")).toContainText("Light and energy");
    await expect(page.locator(".mu-RecordList")).not.toContainText("by |");
    const summary = page.locator(".mu-intro summary");
    await summary.press("Enter");
    await expect(page.locator(".mu-intro p")).toBeVisible();
    await expect(page.locator(".mu-intro p")).toHaveText(excerpt);
    await shoot("long-heading");
    await summary.press("Enter");
    await expect(page.locator(".mu-intro p")).toBeHidden();
    base.generationId = crypto.randomUUID();
    sequence = 0;

    await send({ ...base, state: "capturing", captureRevision: 0 });
    await shoot("loading-capturing");
    await send({ ...base, state: "analyzing" });
    await shoot("loading-analyzing");
    await send({ ...base, state: "generating", pack });
    await send({
      ...base,
      state: "streaming",
      // Streamed frames are validated, complete programs that grow; the renderer never sees a raw prefix.
      program: `root = Stack([Heading("e1"),Paragraph("e2"),RecordList(${JSON.stringify(aliases.slice(2, 4))})])`,
    });
    await expect(page.locator(".mu-stack > p")).toBeVisible();
    await shoot("streaming");

    const records = `root = Stack([Heading("e1"),Grid([Search(),RecordFilter(),RecordSort()]),Section("Records",[RecordList(${list})]),Section("Highlights",[CardCollection(${list})]),Section("Details",[DataTable(${list})])])`;
    await send({ ...base, state: "completed", program: records });
    await expect(page.locator(".mu-RecordList article").first()).toBeVisible();
    await shoot("records");
    const resize = page.getByTestId("sidebar-resizer");
    await resize.press("End");
    await expect(resize).toHaveAttribute("aria-valuenow", "340");
    await shoot("expanded");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(
      await page
        .locator(".mu-stack")
        .evaluate((el) => getComputedStyle(el.children[0] ?? el).animationDuration),
    ).toBe("0s");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.getByRole("searchbox").fill("Graphite");
    await expect(page.locator(".mu-RecordList article")).toHaveCount(1);
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.locator(".mu-RecordList article")).toHaveCount(5);
    await expect(page.locator(".mu-table thead th")).toHaveCount(5);
    expect(await page.locator(".mu-table tbody").innerText()).not.toContain(" | ");
    await expect(page.locator(".mu-RecordList article .mu-lead").first()).toHaveText(
      "Graphite Notebook",
    );
    await scroll(".mu-CardCollection, .mu-card");
    await shoot("records-cards");
    await scroll(".mu table");
    await shoot("records-table");

    const insight = `root = Stack([Grid([Metric("${numeric[0]}"),Metric("${numeric[1]}")]),Section("Overview",[Grid([BarChart(${ids}),LineChart(${ids})])]),Section("Timeline",[Timeline(${list})]),Tabs([Section("Details",[Accordion(${list})]),Section("Selection",[Selection(${list})])]),SourcePreview("e1"),Article(["e2","e3"]),Citation("e1"),OpenSource("e1"),LoadMore()])`;
    base.generationId = crypto.randomUUID();
    sequence = 0;
    await send({ ...base, state: "capturing", captureRevision: 0 });
    await send({ ...base, state: "generating", pack });
    await send({ ...base, state: "completed", program: insight });
    await expect(page.locator(".mu figure svg").first()).toBeVisible();
    await shoot("insight");
    await scroll(".mu figure");
    await shoot("charts");
    await scroll(".mu-Timeline");
    await shoot("insight-timeline");
    await scroll(".mu blockquote, .mu-SourcePreview");
    await shoot("insight-preview");
    const summaries = await page.locator(".mu summary").allTextContents();
    expect(new Set(summaries).size).toBe(5);
    await page.locator(".mu summary").first().press("Enter");
    await expect(page.locator(".mu details[open]")).toHaveCount(1);
    await page.locator(".mu-tabs button").last().click();
    await page.locator(".mu-Selection input").first().check();
    await shoot("selection");
    await page.locator(".mv-scroll").evaluate((el) => el.scrollTo(0, 0));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 760));
    await scroll(".mu figure");
    await shoot("insight-narrow");
    const plots = await page
      .locator(".mu figure")
      .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().left));
    expect(plots[0]).toBe(plots[1]);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));

    base.generationId = crypto.randomUUID();
    sequence = 0;
    await send({ ...base, state: "capturing", captureRevision: 0 });
    await send({
      ...base,
      state: "failed",
      message: "The plan references evidence outside the authorized selection.",
    });
    await shoot("failure");
    await expect(page.getByText("Morph couldn’t finish this page")).toBeVisible();
    await expect(
      page.getByText("The plan references evidence outside the authorized selection."),
    ).toBeHidden();
    await page.getByText("Technical details").click();
    await expect(
      page.getByText("The plan references evidence outside the authorized selection."),
    ).toBeVisible();
    await page.evaluate(() => window.morph?.theme.set("system"));
  } finally {
    await app.close();
    await fx.close();
  }
});
