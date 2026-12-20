import { copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { captureWindow, chooseFocus, launch, snapshot, submitMorph } from "./helpers";

/**
 * P14G same-page objectives on the real Wikivoyage Kyoto article. Capture, retrieval, the
 * coordinator, validation and the renderer run for real; the plan and program come from local
 * replay scripts (development builds only, MORPH_REPLAY_FILE), so no inference request can be
 * made. The scripts are compositions over the page's own passages, so this proves that the
 * library, the policy and the shell carry two objectives on one page to two different
 * interfaces. It does not prove that a model chooses them: that is the live run's job.
 * Opt-in: MORPH_PUBLIC_COMPAT=1 (real public site).
 */
test.skip(!process.env.MORPH_PUBLIC_COMPAT, "set MORPH_PUBLIC_COMPAT=1 to open real public sites");
test.describe.configure({ mode: "serial" });

const url = "https://en.wikivoyage.org/wiki/Kyoto";
const understand =
  "Help me understand Kyoto's districts, attractions and important cultural sites.";
const plan = "Help me organize a two-day visit using the information available on this page.";
const fixtures = resolve(import.meta.dirname, "../fixtures/replay");
const script = resolve(tmpdir(), `morph-p14g-objectives-${process.pid}.json`);
const shots = resolve(import.meta.dirname, "../../test-results/p14g");
const use = (name: string) => copyFileSync(resolve(fixtures, `${name}.json`), script);

let app: ElectronApplication;
let page: Page;
const surface = () => page.getByTestId("morph-view");

test.beforeAll(async () => {
  mkdirSync(shots, { recursive: true });
  use("kyoto-understand");
  ({ app, page } = await launch(undefined, { MORPH_REPLAY_FILE: script }, "public"));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await page.evaluate((input) => window.morph?.browser.execute({ type: "tab.create", input }), url);
  await expect
    .poll(
      async () => {
        const tab = (await snapshot(page)).tabs.find((t) => t.url === url);
        return tab?.lifecycle === "ready" && !tab.loading;
      },
      { timeout: 45_000 },
    )
    .toBe(true);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Morph", exact: true }).click();
});
test.afterAll(async () => {
  await app?.close();
});

test("objective A builds an exploration of districts and sites", async () => {
  test.setTimeout(90_000);
  const view = surface();
  await chooseFocus(view, understand);
  await submitMorph(view);
  await expect(view).toHaveAttribute("data-state", "completed", { timeout: 60_000 });
  await expect(view.locator(".mv-result .mu-explorer")).toHaveCount(1);
  await expect(view.locator(".mv-result .mu-planner")).toHaveCount(0);
  await expect(view.locator(".mv-result")).toContainText("Higashiyama");
  await page.waitForTimeout(1800);
  await captureWindow(app, resolve(shots, "kyoto-understand.png"));
});

test("objective B on the same page builds a planner the user arranges", async () => {
  test.setTimeout(90_000);
  const view = surface();
  use("kyoto-plan");
  await chooseFocus(view, plan);
  await submitMorph(view);
  await expect(view.locator(".mv-result .mu-planner")).toHaveCount(1, { timeout: 60_000 });
  await expect(view).toHaveAttribute("data-state", "completed");
  const planner = view.locator(".mv-result .mu-planner");
  await expect(planner.locator(".mu-plan-lane")).toHaveCount(2);
  await expect(planner).toContainText("nothing here is scheduled for you");
  // Nothing is placed for the user: every item starts unplaced.
  await expect(planner.locator(".mu-plan-pool .mu-plan-item")).toHaveCount(4);
  await planner
    .getByRole("group", { name: "Place Kiyomizu-dera" })
    .getByRole("radio", { name: "Day 1" })
    .check();
  await planner
    .getByRole("group", { name: "Place Teramachi Street" })
    .getByRole("radio", { name: "Day 2" })
    .check();
  await expect(planner.locator(".mu-plan-lane").first().locator(".mu-plan-item")).toHaveCount(1);
  await expect(planner.locator(".mu-plan-lane").last().locator(".mu-plan-item")).toHaveCount(1);
  await expect(planner.locator(".mu-plan-pool .mu-plan-item")).toHaveCount(2);
  // A category is a note beside the board, never a placeable item (P14H).
  const notes = planner.getByRole("region", { name: "Good to know" });
  await expect(notes).toContainText("Temples and parks");
  await expect(planner.getByRole("group", { name: "Place Temples and parks" })).toHaveCount(0);
  // The user's own order within a day, with every item keeping its citations (P14H).
  await planner
    .getByRole("group", { name: "Place Kinkaku-ji" })
    .getByRole("radio", { name: "Day 1" })
    .check();
  const day1 = planner.getByRole("region", { name: "Day 1" });
  await expect(day1.locator(".mu-plan-body b")).toHaveText(["Kiyomizu-dera", "Kinkaku-ji"]);
  await expect(day1.getByRole("button", { name: "Move Kiyomizu-dera up" })).toBeDisabled();
  await day1.getByRole("button", { name: "Move Kinkaku-ji up" }).click();
  await expect(day1.locator(".mu-plan-body b")).toHaveText(["Kinkaku-ji", "Kiyomizu-dera"]);
  for (const entry of await day1.locator(".mu-plan-item").all())
    expect(await entry.locator(".mu-cite").count()).toBeGreaterThan(0);
  await planner.getByRole("button", { name: "Clear plan" }).click();
  await expect(planner.locator(".mu-plan-pool .mu-plan-item")).toHaveCount(4);
  // Clearing can be undone, restoring the same days and order (P14H).
  await planner.getByRole("button", { name: "Undo clear" }).click();
  await expect(day1.locator(".mu-plan-body b")).toHaveText(["Kinkaku-ji", "Kiyomizu-dera"]);
  await planner.getByRole("button", { name: "Clear plan" }).click();
  await expect(planner.locator(".mu-plan-pool .mu-plan-item")).toHaveCount(4);
  await planner
    .getByRole("group", { name: "Place Kiyomizu-dera" })
    .getByRole("radio", { name: "Day 1" })
    .check();
  // A new placement ends the chance to undo the clear.
  await expect(planner.getByRole("button", { name: "Undo clear" })).toHaveCount(0);
  // No time, distance or opening hour appears anywhere in the composition.
  const text = (await view.locator(".mv-result").textContent()) ?? "";
  expect(text).not.toMatch(
    /\b\d{1,2}[:.]\d{2}\b|\b\d+\s?(?:km|min|minutes|hours?)\b|\bopen(?:s|ing)? (?:at|from)\b/i,
  );
  await page.waitForTimeout(1800);
  await captureWindow(app, resolve(shots, "kyoto-plan.png"));
});

test("each objective remembers its own layout", async () => {
  const keys = await page.evaluate(() =>
    Object.keys(JSON.parse(localStorage.getItem("morph.layouts.v1") ?? "{}")),
  );
  // One entry per objective on the page and one per task on the site; nothing readable.
  expect(keys.filter((k) => /^[0-9a-z]+:[0-9a-z]+$/.test(k)).length).toBe(2);
  expect(keys.some((k) => k.endsWith(":plan"))).toBe(true);
  expect(keys.some((k) => k.endsWith(":understand"))).toBe(true);
  expect(JSON.stringify(keys)).not.toMatch(/kyoto|visit|wikivoyage/i);
});
