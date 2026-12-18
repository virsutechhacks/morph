import { type ElectronApplication, expect, type Page, test } from "@playwright/test";
import { inView, launch, snapshot, views } from "./helpers";

/**
 * Real public-site smoke tests. They need network access and depend on third-party sites, so
 * they run only when MORPH_PUBLIC_SMOKE=1; deterministic coverage lives in browser.spec.ts.
 */
test.skip(!process.env.MORPH_PUBLIC_SMOKE, "set MORPH_PUBLIC_SMOKE=1 to browse real sites");
test.describe.configure({ mode: "serial" });

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launch());
});
test.afterAll(async () => {
  await app?.close();
});

const activeTab = async () => {
  const s = await snapshot(page);
  const space = s.spaces.find((x) => x.id === s.activeSpaceId);
  return s.tabs.find((t) => t.id === space?.activeTabId) ?? null;
};
const go = async (input: string) => {
  const field = (await page.getByTestId("new-tab-input").count())
    ? page.getByTestId("new-tab-input")
    : page.getByTestId("address-field");
  await field.click();
  await field.fill(input);
  await field.press("Enter");
};

test("loads a real HTTPS site without claiming it is secure", async () => {
  await go("example.com");
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .toBe("Example Domain");
  expect((await activeTab())?.url).toBe("https://example.com/");
  await expect(page.getByTestId("insecure-indicator")).toHaveCount(0);
  await expect(page.getByText(/secure/i)).toHaveCount(0);
  expect((await views(app)).attached).toHaveLength(1);
});

test("browses Wikipedia with favicons, links and history", async () => {
  await go("https://en.wikipedia.org/wiki/Web_browser");
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .toContain("Web browser");
  await expect
    .poll(async () => (await activeTab())?.favicon, { timeout: 20_000 })
    .toMatch(/^data:image\//);
  const target = await inView<string>(
    app,
    `(() => { const a = document.querySelector('#mw-content-text p a[href*="/wiki/"]:not([href*="/wiki/Help:"]):not([href*="/wiki/File:"])'); a.click(); return a.href; })()`,
  );
  await expect.poll(async () => (await activeTab())?.url, { timeout: 20_000 }).toBe(target);
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .not.toContain("Web browser");
  await page.getByTestId("back-button").click();
  await expect
    .poll(async () => (await activeTab())?.title, { timeout: 20_000 })
    .toContain("Web browser");
});

test("searches with the default engine (Google, AD-37) from the address field", async () => {
  await go("morph browser electron");
  // Google may answer with a consent or traffic-check page; either way it carries the query.
  await expect
    .poll(async () => (await activeTab())?.url ?? "", { timeout: 20_000 })
    .toMatch(/^https:\/\/(?:www|consent)\.google\.com\//);
  // Spaces may be encoded as %20 or +, and a consent page carries the search in `continue`.
  const url = new URL((await activeTab())?.url ?? "");
  const continued = url.searchParams.get("continue");
  const query =
    url.searchParams.get("q") ?? (continued ? new URL(continued).searchParams.get("q") : null);
  expect(query).toBe("morph browser electron");
});

test("certificate errors are shown and never bypassed", async () => {
  await go("https://expired.badssl.com/");
  await expect(page.getByTestId("load-failure")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("load-failure")).toContainText("certificate");
  expect((await activeTab())?.lifecycle).toBe("failed");
  expect((await views(app)).attached).toHaveLength(0);
});
