import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { ContextPack, MorphEvent } from "@morph/contracts";
import { expect, test } from "@playwright/test";
import { startFixtureServer } from "../fixtures/server";
import { captureWindow, launch, snapshot } from "./helpers";

/**
 * P14D experience components, rendered by the real application through the official OpenUI
 * Renderer and the morph-v3 library over real captured fixture evidence (AD-51). The program is
 * written here to reach every new component: these are labelled FIXTURE captures, not live
 * generations. No Gateway request is made. Synthetic images use an unreachable public address,
 * so the honest unavailable-media state is what renders. Opt-in: MORPH_VISUAL_AUDIT=1.
 */
test.skip(!process.env.MORPH_VISUAL_AUDIT, "set MORPH_VISUAL_AUDIT=1 to write fixture screenshots");

const shots = resolve(import.meta.dirname, "../../docs/design/screenshots/p14d-fixtures");

test("experience components: hero, process, navigator, cards, facts, relations, coverage", async () => {
  test.setTimeout(120_000);
  mkdirSync(shots, { recursive: true });
  const fx = await startFixtureServer();
  const { app, page } = await launch(undefined, { MORPH_CAPTURE_ALLOW_LOOPBACK: "1" });
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
    const url = `${fx.origin}/capture/records`;
    await page.getByTestId("new-tab-input").fill(url);
    await page.getByTestId("new-tab-input").press("Enter");
    await expect
      .poll(async () => (await snapshot(page)).tabs.find((t) => t.url === url)?.lifecycle)
      .toBe("ready");
    const tab = (await snapshot(page)).tabs.find((t) => t.url === url);
    if (!tab) throw new Error("Missing tab");
    const captured: ContextPack = await page.evaluate(
      async (req) => {
        await window.morph?.capture.page(req);
        const status = await window.morph?.context.status();
        const key = status?.ok && status.value.snapshots[0]?.key;
        if (!key) throw new Error("Missing capture");
        const data = await window.morph?.context.inspect({
          objective: "stories, products, and how to compare them",
          sources: [key],
        });
        if (!data?.ok) throw new Error("Missing context");
        return data.value.pack;
      },
      { tabId: tab.id, pageInstanceId: tab.pageInstanceId },
    );
    expect(captured.requirements?.length).toBeGreaterThan(1);
    // Two captured records become synthetic, clearly fake images so the registry has media.
    const pack = structuredClone(captured);
    expect(pack.records.length).toBeGreaterThanOrEqual(6);
    for (const [n, index] of [4, 5].entries()) {
      const record = pack.records[index];
      if (!record) throw new Error("Missing record");
      record.kind = "image";
      record.fields = [];
      record.text = `Fixture figure ${n}`;
      record.media = {
        src: `https://unreachable.invalid/fixture-${n}.png`,
        width: 400,
        height: 260,
        naturalWidth: 800,
        naturalHeight: 520,
        alt: null,
        caption: `Fixture figure ${n}`,
        href: null,
        credit: null,
      };
    }
    await page.getByRole("button", { name: "Morph", exact: true }).click();
    await expect(page.getByTestId("morph-view")).toBeVisible();
    const base = {
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
      navigationEpoch: tab.navigationEpoch,
      generationId: crypto.randomUUID(),
      captureRevision: 1,
      library: "morph-v4" as const,
      message: "",
    };
    let sequence = 0;
    const send = (frame: Omit<MorphEvent, "sequence">) =>
      app.evaluate(
        ({ BrowserWindow }, data) =>
          BrowserWindow.getAllWindows()[0]?.webContents.send("morph:progress", data),
        { ...frame, sequence: ++sequence } as MorphEvent,
      );
    const intent = {
      pageKind: "data" as const,
      presentation: "exploration" as const,
      groups: [{ role: "topic" as const, evidence: ["e1", "e2"] }],
      interactions: [],
      relationships: [],
      uncertainty: [],
      unsupported: [],
      pattern: "explainer" as const,
      media: ["m1"],
      coverage: (pack.requirements ?? []).map((r, i) => ({
        requirement: r.id,
        status:
          i === 0
            ? ("supported" as const)
            : i === 1
              ? ("partial" as const)
              : ("unsupported" as const),
        evidence: i < 2 ? ["e1"] : [],
      })),
    };
    const program = [
      "root = Stack([hero, steps, topics, cards, facts, rel, cover, more])",
      'hero = Hero("Fixture Collection Guide", "A synthetic overview of the captured fixture records, written only to exercise the layout.", ["e1","e2"], "m1")',
      'steps = Process("How to review the records", [Step("Scan the list", "Start with the captured records in page order.", ["e1"]), Step("Compare details", "Look at the fields each record carries.", ["e2"], "m2"), Step("Open the source", "Inspect any record on the original page.", ["e3"])])',
      'topics = Explorer("Records to explore", [Topic("First record", "The first captured record on the page.", ["e1"], "m1"), Topic("Second record", "The second captured record on the page.", ["e2"]), Topic("Third record", "The third captured record on the page.", ["e3"])])',
      'cards = Cards("Side by side", [Topic("Record one", "Captured fields of the first record.", ["e1"], "m1"), Topic("Record two", "Captured fields of the second record.", ["e2"], "m2"), Topic("Record three", "Captured fields of the third record.", ["e3"])])',
      'facts = Grid([Facts("At a glance", [Fact("First", "e1"), Fact("Second", "e2")]), Insight("Every value above is copied from the captured page.", ["e1","e2"], "key")])',
      'rel = Relations("How records relate", [Relation("First record", "precedes", "Second record", ["e1","e2"])])',
      "cover = Coverage()",
      'more = Disclosure("Captured passages", [Article(["e1","e2","e3"])])',
    ].join("\n");
    await send({ ...base, state: "capturing", captureRevision: 0 });
    await send({ ...base, state: "generating", pack, intent });
    await send({ ...base, state: "completed", program, intent });
    const view = page.getByTestId("morph-view");
    await expect(view.locator(".mu-hero h1")).toHaveText("Fixture Collection Guide");
    // Unregistered generation: media resolves as unavailable, never a broken image.
    await expect(view.locator(".mu-hero .mu-media[data-state='unavailable']")).toBeVisible();
    await expect(view.locator(".mu-hero .mu-media")).toContainText("View in source");
    // Process explorer: selecting a stage changes the panel; arrows move focus.
    const rail = view.locator(".mu-rail [role='tab']");
    await expect(rail).toHaveCount(3);
    await rail.nth(1).click();
    await expect(view.locator(".mu-process-panel h4")).toContainText("Compare details");
    await rail.nth(1).press("ArrowRight");
    await expect(view.locator(".mu-process-panel h4")).toContainText("Open the source");
    await view.getByRole("button", { name: "← Previous" }).click();
    await expect(view.locator(".mu-process-panel h4")).toContainText("Compare details");
    // Navigator detail panel follows the selection.
    await view.locator(".mu-explorer-list [role='tab']").nth(2).click();
    await expect(view.locator(".mu-explorer-panel h4")).toContainText("Third record");
    await expect(view.locator(".mu-coverage li")).toHaveCount(pack.requirements?.length ?? 0);
    await expect(view.locator(".mu-coverage [data-status='unsupported']").first()).toContainText(
      "Not in the captured page",
    );
    const shoot = async (name: string, width = 1440) => {
      await app.evaluate(
        ({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setSize(w, 900),
        width,
      );
      for (const theme of ["light", "dark"] as const) {
        await page.evaluate((t) => window.morph?.theme.set(t), theme);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.waitForTimeout(400);
        expect(
          await page.locator(".mv-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
        await captureWindow(app, resolve(shots, `fixture-${name}-${theme}.png`));
      }
    };
    const scroll = (selector: string) =>
      view
        .locator(selector)
        .first()
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await scroll(".mu-hero");
    await shoot("hero");
    await scroll(".mu-process");
    await shoot("process");
    await scroll(".mu-cards");
    await shoot("cards");
    await scroll(".mu-coverage");
    await shoot("coverage");
    await scroll(".mu-hero");
    await shoot("narrow", 820);
  } finally {
    await app.close();
    await fx.close();
  }
});
