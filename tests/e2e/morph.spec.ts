import type { MorphEvent } from "@morph/contracts";
import { expect, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { captureWindow, inView, launch, snapshot, views } from "./helpers";
import { exerciseQueries, measureMorph } from "./morph-measure";

test("detaching the document preserves identity, scroll, history and load-more capability", async () => {
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    for (const path of ["/a", "/capture/infinite"]) {
      const field = page.getByTestId(path === "/a" ? "new-tab-input" : "address-field");
      await field.fill(fx.origin + path);
      await field.press("Enter");
      await expect
        .poll(
          async () =>
            (await snapshot(page)).tabs.find((t) => t.url === fx.origin + path)?.lifecycle,
        )
        .toBe("ready");
    }
    const tab = (await snapshot(page)).tabs.find((t) => t.url?.endsWith("infinite"));
    if (!tab) throw new Error("Missing tab");
    const before = (await views(app)).attached[0]?.webContentsId;
    const y = await inView(app, "window.scrollTo(0,120); window.scrollY");
    expect(y).toBe(120);
    const mode = async (name: string) => page.getByRole("button", { name, exact: true }).click();
    await mode("Morph");
    await expect.poll(async () => (await views(app)).attached.length).toBe(0);
    await mode("Original");
    await expect.poll(async () => (await views(app)).attached[0]?.webContentsId).toBe(before);
    expect(await inView(app, "window.scrollY")).toBe(y);
    expect(fx.hits.get("/capture/infinite")).toBe(1);
    await mode("Morph");
    await expect.poll(async () => (await views(app)).attached.length).toBe(0);
    // Test-only loopback captures cannot enter inference. Exercise the real loader while detached.
    const result = await page.evaluate((req) => window.morph?.capture.loadMore(req), {
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
    });
    expect(result).toMatchObject({
      ok: true,
      value: { newRecords: 8, totalRecords: 14, stopReason: "end-of-content" },
    });
    await mode("Original");
    await page.getByTestId("back-button").click();
    await expect.poll(async () => (await views(app)).attached[0]?.url).toBe(`${fx.origin}/a`);
  } finally {
    await app.close();
    await fx.close();
  }
});

test("synthetic model stream on captured fixture evidence renders progressively and stays local to one tab", async () => {
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    const url = `${fx.origin}/capture/infinite`;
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
          objective: "story points",
          sources: [key],
        });
        if (!data?.ok) throw new Error("Missing context");
        return data.value.pack;
      },
      { tabId: tab.id, pageInstanceId: tab.pageInstanceId },
    );
    expect(pack.records.length).toBeGreaterThanOrEqual(2);
    await captureWindow(app, "/private/tmp/morph-p9-fixture-original.png");
    const mode = async (name: string) => page.getByRole("button", { name, exact: true }).click();
    await mode("Morph");
    await expect(page.getByTestId("morph-view")).toBeVisible();
    const finish = await measureMorph(page, tab.id);
    const base = {
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
      navigationEpoch: tab.navigationEpoch,
      generationId: crypto.randomUUID(),
      captureRevision: 1,
      library: "morph-v3" as const,
      message: "",
    };
    const send = async (frame: MorphEvent) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("morph:progress", data),
        frame,
      );
    await send({ ...base, sequence: 1, state: "capturing", captureRevision: 0 });
    await send({ ...base, sequence: 2, state: "generating", pack });
    await send({
      ...base,
      sequence: 3,
      state: "streaming",
      program: 'root = Stack([Paragraph("e1")])',
    });
    await expect(page.locator(".mu")).toHaveAttribute("inert", "");
    // The preview shows the pinned e1 text exactly (the pack now leads with the introduction).
    await expect(page.locator(".mu")).toContainText((pack.records[0]?.text ?? "").slice(0, 16));
    // Story records, wherever the introduction places them in the pack.
    const [a, b] = pack.records.flatMap((r, i) =>
      r.reference.unit === "record" ? [`"e${i + 1}"`] : [],
    );
    const program = `root = Stack([Grid([Search(),RecordFilter(),RecordSort()]),Section("Records",[RecordList([${a},${b}])]),Tabs([Section("Details",[Accordion([${a},${b}])]),Section("Selection",[Selection([${a},${b}])])])])`;
    await send({ ...base, sequence: 4, state: "completed", program });
    await expect(page.locator(".mu-RecordList article")).toHaveCount(2);
    expect(await exerciseQueries(page.getByTestId("morph-view"))).toMatchObject({
      rows: 2,
      searchEmpty: true,
      searchRestored: true,
      sortReversed: true,
      orderRestored: true,
      filterApplied: true,
      filterRestored: true,
    });
    const search = page.getByRole("searchbox");
    await search.fill("nonmatching");
    await expect(page.locator(".mu-RecordList article")).toHaveCount(0);
    await search.fill("");
    await page.getByLabel("Sort records").selectOption("descending");
    await page.getByRole("button", { name: "Selection", exact: true }).click();
    await page.locator(".mu-Selection input").first().check();
    await page.getByLabel("Filter records").selectOption("selected");
    await expect(page.locator(".mu-RecordList article")).toHaveCount(1);
    await page.locator(".mu-RecordList .mu-cite").first().click();
    await expect(page.getByLabel("Source inspection")).toContainText("Story");
    const report = await finish();
    expect(report).toMatchObject({
      pinned: true,
      previews: 1,
      bindings: 6,
      matched: 6,
      sourceMatches: true,
    });
    expect(report.firstComponentMs).not.toBeNull();
    expect(report.completionMs).not.toBeNull();
    await page.getByLabel("Close sources").click();
    await mode("Original");
    await expect.poll(async () => (await views(app)).attached.length).toBe(1);
    await mode("Morph");
    await expect(page.locator(".mu-RecordList article")).toHaveCount(1);
    await page.evaluate(
      (input) => window.morph?.browser.execute({ type: "tab.create", input }),
      `${fx.origin}/b`,
    );
    await expect.poll(async () => (await views(app)).attached[0]?.url).toBe(`${fx.origin}/b`);
    await expect(page.locator(".mu")).toBeHidden();
    await page.evaluate(
      (tabId) => window.morph?.browser.execute({ type: "tab.select", tabId }),
      tab.id,
    );
    await expect(page.locator(".mu")).toBeVisible();
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((t) => window.morph?.theme.set(t), theme);
      await app.evaluate(
        ({ BrowserWindow }, w) =>
          BrowserWindow.getAllWindows()[0]?.setSize(w, w === 800 ? 560 : 800),
        theme === "light" ? 1280 : 800,
      );
      await page.waitForTimeout(300);
      expect(
        await page.locator(".mv-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await captureWindow(app, `/private/tmp/morph-p9-fixture-${theme}.png`);
    }
    // Exercise the other registered components through the same official renderer.
    const numeric = pack.records
      .flatMap((record, i) =>
        record.fields.flatMap((field, j) =>
          field.value?.unit === "points" && field.value.number !== null ? [`e${i + 1}.${j}`] : [],
        ),
      )
      .slice(0, 2);
    expect(numeric).toHaveLength(2);
    const ids = JSON.stringify(numeric);
    const remaining = `root=Stack([Heading(${a}),Article([${b}]),SourcePreview(${a}),Citation(${a}),CardCollection([${b}]),DataTable([${a}]),ComparisonTable([${a},${b}]),Timeline([${b}]),Metric("${numeric[0]}"),BarChart(${ids}),LineChart(${ids}),OpenSource(${a}),LoadMore()])`;
    base.generationId = crypto.randomUUID();
    await send({ ...base, sequence: 1, state: "capturing", captureRevision: 0 });
    await send({ ...base, sequence: 2, state: "generating", pack });
    await send({ ...base, sequence: 3, state: "completed", program: remaining });
    await expect(page.locator(".mu h2")).toContainText("Story");
    await expect(
      page.locator(".mu-Article, .mu-CardCollection, .mu-Timeline, .mu-card, .mu blockquote"),
    ).toHaveCount(5);
    await expect(page.locator(".mu table")).toHaveCount(2);
    await expect(page.locator(".mu figure svg")).toHaveCount(2);
    await expect(page.locator(".mu rect")).toHaveCount(2);
    await expect(page.locator(".mu circle")).toHaveCount(2);
    await expect(page.locator(".mu").getByRole("button", { name: "Load more" })).toBeEnabled();
    await send({ ...base, state: "stale", sequence: 4, message: "Source changed" });
    await send({ ...base, state: "completed", sequence: 5, program });
    await expect(page.getByTestId("morph-view")).toHaveAttribute("data-state", "stale");
    await expect(page.locator(".mu")).toHaveAttribute("inert", "");
  } finally {
    await app.close();
    await fx.close();
  }
});
