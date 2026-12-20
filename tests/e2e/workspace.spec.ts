import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { ContextPack, LocalCollection, WorkspaceEvent } from "@morph/contracts";
import { expect, type Page, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { captureWindow, launch, snapshot, views } from "./helpers";

const shots = resolve(import.meta.dirname, "../../docs/design/screenshots/p14-fixtures");

async function open(page: Page, url: string, first: boolean) {
  if (first) {
    await page.getByTestId("new-tab-input").fill(url);
    await page.getByTestId("new-tab-input").press("Enter");
  } else {
    await page.getByTestId("new-tab-button").click();
    await page.getByTestId("new-tab-input").fill(url);
    await page.getByTestId("new-tab-input").press("Enter");
  }
  await expect
    .poll(async () => (await snapshot(page)).tabs.find((t) => t.url === url)?.lifecycle)
    .toBe("ready");
  const tab = (await snapshot(page)).tabs.find((t) => t.url === url);
  if (!tab) throw new Error(`Missing ${url}`);
  return tab;
}

test("listing tabs reads nothing; a synthetic two-source workspace renders, inspects and goes stale", async () => {
  test.setTimeout(90_000);
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    const a = await open(page, `${fx.origin}/capture/records`, true);
    const b = await open(page, `${fx.origin}/capture/infinite`, false);
    const unrelated = await open(page, `${fx.origin}/b`, false);

    // The composer lists every tab but reads none of them, and detaches the website view.
    await page.getByTestId("workspace-button").click();
    const composer = page.getByTestId("workspace-composer");
    await expect(composer).toBeVisible();
    await expect.poll(async () => (await views(app)).attached.length).toBe(0);
    await expect(composer.getByRole("checkbox")).toHaveCount(3);
    for (const box of await composer.getByRole("checkbox").all()) await expect(box).toBeDisabled();
    await expect(composer).toContainText("Only public HTTPS pages");
    const status = await page.evaluate(() => window.morph?.context.status());
    expect(status?.ok && status.value.snapshots).toEqual([]);
    await composer.getByRole("button", { name: "Close workspace composer" }).click();
    await expect.poll(async () => (await views(app)).attached.length).toBe(1);

    // With generation paused, main refuses the start before reading any selected tab. Unknown
    // generations and oversized selections are rejected.
    const progress = page.evaluate(
      () =>
        new Promise<unknown>((done) => {
          const off = window.morph?.workspace.onProgress((event) => {
            if (event.state === "failed") {
              off?.();
              done(event);
            }
          });
        }),
    );
    const refusals = await page.evaluate(
      async (ref) => {
        const workspaceId = crypto.randomUUID();
        const bridge = window.morph?.workspace;
        const start = await bridge?.command({
          type: "start",
          workspaceId,
          generationId: crypto.randomUUID(),
          title: "Paused",
          objective: "stories",
          sources: [ref],
          consent: true,
        });
        const cancel = await bridge?.command({
          type: "cancel",
          workspaceId,
          generationId: crypto.randomUUID(),
        });
        const many = await bridge?.command({
          type: "start",
          workspaceId,
          generationId: crypto.randomUUID(),
          title: "T",
          objective: "stories",
          sources: Array.from({ length: 5 }, (_, i) => ({ ...ref, tabId: `tab_abcdefg${i}` })),
          consent: true,
        } as never);
        return [start, cancel, many].map((r) => (r?.ok ? "ok" : r?.error.code));
      },
      { tabId: a.id, pageInstanceId: a.pageInstanceId, navigationEpoch: a.navigationEpoch },
    );
    expect(refusals).toEqual(["ok", "browser.invalid_operation", "ipc.invalid_payload"]);
    expect(await progress).toMatchObject({ message: "Comparing tabs is paused for now." });
    const after = await page.evaluate(() => window.morph?.context.status());
    expect(after?.ok && after.value.snapshots).toEqual([]);

    // Evidence from both fixtures through the real capture, index and context engine.
    const pack: ContextPack = await page.evaluate(
      async (tabs) => {
        for (const t of tabs) await window.morph?.capture.page(t);
        const state = await window.morph?.context.status();
        if (!state?.ok) throw new Error("Missing status");
        const sources = tabs.map(
          (t) => state.value.snapshots.find((s) => s.key.tabId === t.tabId)?.key,
        );
        const data = await window.morph?.context.inspect({
          objective: "stories points",
          sources: sources as never,
        });
        if (!data?.ok) throw new Error("Missing context");
        return data.value.pack;
      },
      [a, b].map((t) => ({ tabId: t.id, pageInstanceId: t.pageInstanceId })),
    );
    expect(pack.mode).toBe("multi");
    const aliasesOf = (n: number) =>
      pack.records.flatMap((r, i) =>
        r.reference.snapshotId === pack.sources[n]?.key.snapshotId ? [`e${i + 1}`] : [],
      );
    const [first, second] = [aliasesOf(0), aliasesOf(1)];
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    const anchor = pack.records.find(
      (r) =>
        r.reference.snapshotId === pack.sources[0]?.key.snapshotId && r.reference.unit !== "block",
    );
    if (!anchor) throw new Error("Missing record container");
    const members = pack.records
      .filter(
        (r) =>
          r.reference.blockId === anchor.reference.blockId &&
          r.reference.snapshotId === anchor.reference.snapshotId,
      )
      .map(({ lexical, headingMatches, rank, score, ...evidence }) => evidence);
    const collection: LocalCollection = {
      alias: "c1",
      key: pack.sources[0]?.key as LocalCollection["key"],
      host: anchor.reference.blockId,
      records: members as LocalCollection["records"],
      limited: false,
    };
    const workspaceId = crypto.randomUUID();
    const source = (t: typeof a, i: number) => ({
      tabId: t.id,
      pageInstanceId: t.pageInstanceId,
      navigationEpoch: t.navigationEpoch,
      title: pack.sources[i]?.title ?? "",
      url: pack.sources[i]?.url ?? "",
      status: "captured" as const,
      reason: null,
      key: pack.sources[i]?.key ?? null,
      evidence: i ? second.length : first.length,
      local: i ? second.length : first.length,
    });
    const base = {
      workspaceId,
      generationId: crypto.randomUUID(),
      title: "Story sources",
      objective: "stories points",
      message: "",
      sources: [source(a, 0), source(b, 1)],
      library: "morph-v6" as const,
    };
    const send = (event: WorkspaceEvent) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("workspace:progress", data),
        event,
      );
    await send({ ...base, sequence: 1, state: "capturing", message: "Reading sources…" });
    await send({ ...base, sequence: 2, state: "generating", pack, collections: [collection] });
    const program = `root = Stack([Section("Shared",[ComparisonTable(["${first[0]}","${second[0]}"])]),SourceSection(1,[Grid([Search(),RecordSort()]),RecordList(["c1"])]),SourceSection(2,[RecordList(${JSON.stringify(second.slice(0, 3))})])])`;
    await send({ ...base, sequence: 3, state: "completed", program });

    // The sidebar lists the session workspace; opening it shows the source set and app.
    await page
      .getByTestId("workspace-list")
      .getByRole("button", { name: /Story sources/ })
      .click();
    const view = page.getByTestId("workspace-view");
    await expect(view).toBeVisible();
    await expect(view).toHaveAttribute("data-state", "completed");
    await expect.poll(async () => (await views(app)).attached.length).toBe(0);
    const strip = view.getByRole("list", { name: "Sources" });
    await expect(strip.getByRole("listitem")).toHaveCount(2);
    await expect(strip).toContainText("passages sent");
    await expect(strip).not.toContainText("Fixture B");
    await expect(view.locator(".mu .mu-source")).toHaveCount(2);
    await expect(view.locator(".mu-RecordList").first().locator("article")).toHaveCount(
      members.length,
    );
    // Differently labelled points sit side by side; absence is never claimed for them.
    const labels = [first[0], second[0]].map((alias) => {
      const record = pack.records[Number(alias?.slice(1)) - 1];
      return (record?.fields.find((f) => f.label)?.label ?? record?.headings.at(-1) ?? "").trim();
    });
    const table = view.locator("table").first();
    await expect(table.locator(".mu-cite", { hasText: "S1" })).toHaveCount(1);
    await expect(table.locator(".mu-cite", { hasText: "S2" })).toHaveCount(1);
    if (labels[0]?.toLowerCase() !== labels[1]?.toLowerCase())
      await expect(table).not.toContainText("Not stated in this source");

    // Local interactions: search and sort change only the rendered records.
    const search = view.getByRole("searchbox");
    await search.fill("zzzz-no-match");
    await expect(view.locator(".mu-RecordList").first().locator("article")).toHaveCount(0);
    await search.fill("");
    await expect(view.locator(".mu-RecordList").first().locator("article")).toHaveCount(
      members.length,
    );

    // Citations open the evidence panel grouped by source.
    await view.locator(".mu-cite").first().click();
    const aside = view.getByLabel("Evidence by source");
    await expect(aside).toBeVisible();
    await aside.getByRole("button", { name: "All sources" }).click();
    await expect(aside.getByRole("region")).toHaveCount(2);

    mkdirSync(shots, { recursive: true });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    await page.evaluate(() => window.morph?.theme.set("light"));
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.waitForTimeout(400); // let colour transitions settle
    await captureWindow(app, resolve(shots, "fixture-workspace-light.png"));
    await page.evaluate(() => window.morph?.theme.set("dark"));
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.waitForTimeout(400); // let colour transitions settle
    await captureWindow(app, resolve(shots, "fixture-workspace-dark.png"));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(820, 760));
    await expect(aside).toBeVisible();
    await page.waitForTimeout(400); // let colour transitions settle
    await captureWindow(app, resolve(shots, "fixture-workspace-narrow.png"));
    await page.evaluate(() => window.morph?.theme.set("system"));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));

    // A changed source keeps the last app visible, labels the source and offers Refresh.
    await send({
      ...base,
      sequence: 4,
      state: "stale",
      message: "Capture Records changed. Refresh to use current content.",
      sources: [
        { ...source(a, 0), status: "updated", key: null, reason: "The page changed." },
        source(b, 1),
      ],
    });
    await expect(view).toHaveAttribute("data-state", "stale");
    await expect(view.getByTestId("workspace-status")).toContainText("Refresh");
    await expect(view.locator(".mu")).toHaveAttribute("inert", "");
    await expect(strip).toContainText("Changed");

    // Choosing a tab returns to browsing and reattaches its live view.
    await page.locator(`[data-tab-id="${unrelated.id}"]`).click();
    await expect(view).toBeHidden();
    await expect.poll(async () => (await views(app)).attached[0]?.url).toBe(unrelated.url);
    expect(fx.hits.get("/b")).toBe(1);
  } finally {
    await app.close();
    await fx.close();
  }
});

test("validated plan pairings align related points without claiming equivalence or absence (AD-49)", async () => {
  test.setTimeout(90_000);
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    const a = await open(page, `${fx.origin}/compare/runtime-a`, true);
    const b = await open(page, `${fx.origin}/compare/runtime-b`, false);
    const objective =
      "Compare the process models: main or core process, renderer or webview processes and isolation.";
    const pack: ContextPack = await page.evaluate(
      async ({ tabs, objective }) => {
        for (const t of tabs) await window.morph?.capture.page(t);
        const state = await window.morph?.context.status();
        if (!state?.ok) throw new Error("Missing status");
        const sources = tabs.map(
          (t) => state.value.snapshots.find((s) => s.key.tabId === t.tabId)?.key,
        );
        const data = await window.morph?.context.inspect({ objective, sources: sources as never });
        if (!data?.ok) throw new Error("Missing context");
        return data.value.pack;
      },
      { tabs: [a, b].map((t) => ({ tabId: t.id, pageInstanceId: t.pageInstanceId })), objective },
    );
    expect(pack.mode).toBe("multi");
    // The cited points are the section paragraphs, as a generated comparison would cite them.
    const aliases = pack.records.flatMap((r, i) => (r.kind === "paragraph" ? [`e${i + 1}`] : []));
    expect(aliases).toHaveLength(9);
    const recordOf = (alias: string) => pack.records[Number(alias.slice(1)) - 1];
    const find = (heading: string, n = 0) => {
      const alias = aliases.filter((x) => recordOf(x)?.headings.at(-1) === heading)[n];
      if (!alias) throw new Error(`Missing ${heading}`);
      return alias;
    };
    // The plan's proposals: an overview against the core (no shared distinctive term), the
    // renderer against the WebView (corroborated), and a renderer point against the core.
    const relationships = [
      {
        intent: "compare" as const,
        left: find("The multi-process model"),
        right: find("The Core Process"),
      },
      {
        intent: "compare" as const,
        left: find("The renderer process"),
        right: find("The WebView Process"),
      },
      {
        intent: "compare" as const,
        left: find("The renderer process", 1),
        right: find("The Core Process", 1),
      },
    ];
    const ofSource = (n: number) =>
      aliases.filter((x) => recordOf(x)?.reference.snapshotId === pack.sources[n]?.key.snapshotId);
    const intent = {
      pageKind: "article" as const,
      presentation: "comparison" as const,
      groups: [
        { role: "entity" as const, evidence: ofSource(0) },
        { role: "entity" as const, evidence: ofSource(1) },
      ],
      interactions: ["inspect-source" as const],
      relationships,
      uncertainty: [],
      unsupported: [],
    };
    const source = (t: typeof a, i: number) => ({
      tabId: t.id,
      pageInstanceId: t.pageInstanceId,
      navigationEpoch: t.navigationEpoch,
      title: pack.sources[i]?.title ?? "",
      url: pack.sources[i]?.url ?? "",
      status: "captured" as const,
      reason: null,
      key: pack.sources[i]?.key ?? null,
      evidence: ofSource(i).length,
      local: ofSource(i).length,
    });
    const base = {
      workspaceId: crypto.randomUUID(),
      generationId: crypto.randomUUID(),
      title: "Process models",
      objective,
      message: "",
      sources: [source(a, 0), source(b, 1)],
      library: "morph-v6" as const,
    };
    const send = (event: WorkspaceEvent) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("workspace:progress", data),
        event,
      );
    await send({ ...base, sequence: 1, state: "capturing", message: "Reading sources…" });
    await send({ ...base, sequence: 2, state: "generating", pack, collections: [], intent });
    const program = `root = Stack([ComparisonTable(${JSON.stringify(aliases)})])`;
    await send({ ...base, sequence: 3, state: "completed", program });
    await page
      .getByTestId("workspace-list")
      .getByRole("button", { name: /Process models/ })
      .click();
    const view = page.getByTestId("workspace-view");
    await expect(view).toHaveAttribute("data-state", "completed");
    const table = view.locator("table").first();

    // One related row: each point keeps its own label and citation; nothing is marked absent.
    const related = table.locator('tr[data-relation="related"]');
    await expect(related).toHaveCount(1);
    await expect(related).toContainText("The renderer process");
    await expect(related).toContainText("The WebView Process");
    await expect(related.locator(".mu-cite", { hasText: "S1" })).toHaveCount(1);
    await expect(related.locator(".mu-cite", { hasText: "S2" })).toHaveCount(1);
    await expect(table.locator('tr[data-relation="equivalent"]')).toHaveCount(0);
    await expect(table.locator("caption")).toContainText("1 similar point, not proven the same");
    await expect(table.locator("caption")).toContainText(
      "2 suggested matches not supported, so kept apart",
    );
    await expect(table).not.toContainText("Not stated in this source");
    // Every cited point is shown exactly once, with evidence navigation.
    await expect(table.locator(".mu-cite")).toHaveCount(aliases.length);

    await related.locator(".mu-cite", { hasText: "S2" }).click();
    const aside = view.getByLabel("Evidence by source");
    await expect(aside).toBeVisible();
    await expect(aside.getByRole("region")).toHaveCount(1);

    mkdirSync(shots, { recursive: true });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1280, 800));
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((v) => window.morph?.theme.set(v), theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.waitForTimeout(400); // let colour transitions settle
      await captureWindow(app, resolve(shots, `fixture-comparison-related-${theme}.png`));
    }
    await page.evaluate(() => window.morph?.theme.set("system"));
  } finally {
    await app.close();
    await fx.close();
  }
});
