import { describe, expect, test } from "vitest";
import { BrowserModel, type IdFactory, MAX_CLOSED_TABS } from "./model.js";
import { persistedSessionSchema, selectRestorable, serializeSession } from "./session.js";

const sequentialIds = (): IdFactory => {
  let n = 0;
  return (prefix) => `${prefix}_${String(++n).padStart(6, "0")}`;
};
const make = () => new BrowserModel(sequentialIds());
const url = (path: string) => `https://example.test/${path}`;

describe("tabs", () => {
  test("create appends, activates and bumps the revision", () => {
    const m = make();
    const r0 = m.currentRevision;
    const a = m.createTab({ url: url("a") });
    const b = m.createTab({ url: url("b") });
    expect(m.orderedTabIds()).toEqual([a, b]);
    expect(m.activeTabId).toBe(b);
    expect(m.tab(a).lifecycle).toBe("unloaded");
    expect(m.currentRevision).toBeGreaterThan(r0);
  });

  test("a tab without URL is a new-tab page", () => {
    const m = make();
    expect(m.tab(m.createTab()).lifecycle).toBe("new");
  });

  test("rejects non-web URLs", () => {
    expect(() => make().createTab({ url: "file:///etc/passwd" })).toThrow(/Not a web URL/);
  });

  test("background creation keeps the active tab", () => {
    const m = make();
    const a = m.createTab({ url: url("a") });
    const b = m.createTab({ url: url("b"), activate: false, afterTabId: a });
    expect(m.activeTabId).toBe(a);
    expect(m.orderedTabIds()).toEqual([a, b]);
  });

  test("closing the active tab selects the tab below, else above", () => {
    const m = make();
    const [a, b, c] = [
      m.createTab({ url: url("a") }),
      m.createTab({ url: url("b") }),
      m.createTab({ url: url("c") }),
    ];
    m.selectTab(b);
    m.closeTab(b);
    expect(m.activeTabId).toBe(c);
    m.closeTab(c);
    expect(m.activeTabId).toBe(a);
    m.closeTab(a);
    expect(m.activeTabId).toBeNull();
  });

  test("closing a background tab keeps the selection", () => {
    const m = make();
    const a = m.createTab({ url: url("a") });
    const b = m.createTab({ url: url("b") });
    m.closeTab(a);
    expect(m.activeTabId).toBe(b);
    expect(m.hasTab(a)).toBe(false);
  });

  test("reorder within and across the pinned section", () => {
    const m = make();
    const [a, b, c] = [
      m.createTab({ url: url("a") }),
      m.createTab({ url: url("b") }),
      m.createTab({ url: url("c") }),
    ];
    m.reorderTab(c, false, 0);
    expect(m.space(m.activeSpace.id).tabIds).toEqual([c, a, b]);
    m.reorderTab(b, true, 0);
    expect(m.space(m.activeSpace.id).pinnedTabIds).toEqual([b]);
    expect(m.tab(b).pinned).toBe(true);
    expect(m.orderedTabIds()).toEqual([b, c, a]);
  });

  test("pin and unpin move between sections", () => {
    const m = make();
    const a = m.createTab({ url: url("a") });
    const b = m.createTab({ url: url("b") });
    m.setPinned(b, true);
    expect(m.orderedTabIds()).toEqual([b, a]);
    m.setPinned(b, false);
    expect(m.orderedTabIds()).toEqual([b, a]);
    expect(m.tab(b).pinned).toBe(false);
  });

  test("duplicate inserts after the source with the same metadata", () => {
    const m = make();
    const a = m.createTab({ url: url("a"), title: "A" });
    m.createTab({ url: url("b") });
    const d = m.duplicateTab(a);
    expect(m.orderedTabIds()[1]).toBe(d);
    expect(m.tab(d)).toMatchObject({ url: url("a"), title: "A", lifecycle: "unloaded" });
    expect(m.activeTabId).toBe(d);
  });

  test("reopen closed restores space, section and position", () => {
    const m = make();
    const a = m.createTab({ url: url("a") });
    const b = m.createTab({ url: url("b"), pinned: true });
    m.createTab({ url: url("c") });
    m.closeTab(b);
    m.closeTab(a);
    const ra = m.reopenClosedTab();
    const rb = m.reopenClosedTab();
    expect(m.reopenClosedTab()).toBeNull();
    expect(ra && m.tab(ra).url).toBe(url("a"));
    expect(rb && m.tab(rb).pinned).toBe(true);
    expect(m.orderedTabIds()[0]).toBe(rb);
    expect(m.orderedTabIds()[1]).toBe(ra);
  });

  test("new-tab pages are not remembered as closed", () => {
    const m = make();
    m.closeTab(m.createTab());
    expect(m.closedCount()).toBe(0);
  });

  test("closed history is bounded", () => {
    const m = make();
    for (let i = 0; i < MAX_CLOSED_TABS + 5; i++) m.closeTab(m.createTab({ url: url(String(i)) }));
    expect(m.closedCount()).toBe(MAX_CLOSED_TABS);
  });
});

describe("spaces", () => {
  test("each space keeps its own tabs and active tab", () => {
    const m = make();
    const first = m.activeSpace.id;
    const a = m.createTab({ url: url("a") });
    const second = m.createSpace();
    expect(m.space(second).name).toBe("Space 2");
    m.selectSpace(second);
    expect(m.activeTabId).toBeNull();
    const b = m.createTab({ url: url("b") });
    m.selectSpace(first);
    expect(m.activeTabId).toBe(a);
    m.selectTab(b);
    expect(m.activeSpace.id).toBe(second);
  });

  test("moving a tab keeps the selected space and fixes the source selection", () => {
    const m = make();
    const first = m.activeSpace.id;
    const a = m.createTab({ url: url("a") });
    const b = m.createTab({ url: url("b") });
    const second = m.createSpace("Work");
    m.moveTabToSpace(b, second);
    expect(m.activeSpace.id).toBe(first);
    expect(m.activeTabId).toBe(a);
    expect(m.space(second).tabIds).toEqual([b]);
    expect(m.space(second).activeTabId).toBe(b);
    expect(m.tab(b).spaceId).toBe(second);
  });

  test("rename, reorder and delete", () => {
    const m = make();
    const first = m.activeSpace.id;
    const second = m.createSpace();
    m.renameSpace(second, "  Research ");
    expect(m.space(second).name).toBe("Research");
    expect(() => m.renameSpace(second, "  ")).toThrow();
    m.reorderSpace(second, 0);
    expect(m.spaceIds()).toEqual([second, first]);
    m.selectSpace(second);
    m.createTab({ url: url("x") });
    const removed = m.deleteSpace(second);
    expect(removed).toHaveLength(1);
    expect(m.activeSpace.id).toBe(first);
    expect(m.closedCount()).toBe(1);
    expect(() => m.deleteSpace(first)).toThrow(/last space/);
  });

  test("reopening a tab from a deleted space uses the active space", () => {
    const m = make();
    const first = m.activeSpace.id;
    const second = m.createSpace();
    m.selectSpace(second);
    m.createTab({ url: url("x") });
    m.deleteSpace(second);
    const reopened = m.reopenClosedTab();
    expect(reopened && m.tab(reopened).spaceId).toBe(first);
  });

  test("unknown ids fail with typed errors", () => {
    const m = make();
    expect(() => m.selectTab("tab_missing")).toThrow(
      expect.objectContaining({ code: "browser.unknown_tab" }),
    );
    expect(() => m.selectSpace("space_missing")).toThrow(
      expect.objectContaining({ code: "browser.unknown_space" }),
    );
  });
});

describe("lifecycle events", () => {
  const live = () => {
    const m = make();
    const tab = m.createTab({ url: url("a") });
    m.bindWebContents(tab, 7);
    return { m, tab, source: { webContentsId: 7 } };
  };

  test("commit creates a new document identity and epoch", () => {
    const { m, tab, source } = live();
    m.applyLifecycle(tab, source, { type: "navigation-started", url: url("a") });
    m.applyLifecycle(tab, source, { type: "navigation-committed", url: url("a") });
    const first = { ...m.tab(tab) };
    expect(first.pageInstanceId).toBeGreaterThan(0);
    expect(first.navigationEpoch).toBe(1);
    m.applyLifecycle(tab, source, { type: "navigation-committed", url: url("b") });
    expect(m.tab(tab).pageInstanceId).toBeGreaterThan(first.pageInstanceId);
    expect(m.tab(tab).navigationEpoch).toBe(2);
  });

  test("hash anchors keep the epoch; SPA routes advance it without a new document", () => {
    const { m, tab, source } = live();
    m.applyLifecycle(tab, source, { type: "navigation-committed", url: url("a") });
    const page = m.tab(tab).pageInstanceId;
    m.applyLifecycle(tab, source, { type: "same-document-navigation", url: `${url("a")}#section` });
    expect(m.tab(tab).navigationEpoch).toBe(1);
    m.applyLifecycle(tab, source, { type: "same-document-navigation", url: url("a/route") });
    expect(m.tab(tab).navigationEpoch).toBe(2);
    expect(m.tab(tab).pageInstanceId).toBe(page);
  });

  test("documents expose each tab's current identity across spaces", () => {
    const { m, tab, source } = live();
    m.applyLifecycle(tab, source, { type: "navigation-committed", url: url("a") });
    m.applyLifecycle(tab, source, { type: "loading-changed", loading: false });
    const other = m.createTab({ spaceId: m.createSpace("Work") });
    expect(m.document(tab)).toEqual({
      tabId: tab,
      pageInstanceId: m.tab(tab).pageInstanceId,
      navigationEpoch: 1,
      url: url("a"),
      lifecycle: "ready",
    });
    expect(m.documents().map((d) => d.tabId)).toEqual([tab, other]);
    // Page instances are unique across tabs, so evidence from two tabs never shares identity.
    const second = m.createTab({ url: url("a") });
    m.bindWebContents(second, 8);
    m.applyLifecycle(second, { webContentsId: 8 }, { type: "navigation-committed", url: url("a") });
    expect(m.document(second)?.pageInstanceId).not.toBe(m.document(tab)?.pageInstanceId);
    m.closeTab(tab);
    expect(m.document(tab)).toBeNull();
  });

  test("events from a replaced or unknown webContents are rejected", () => {
    const { m, tab } = live();
    const before = m.currentRevision;
    expect(
      m.applyLifecycle(tab, { webContentsId: 99 }, { type: "title-updated", title: "x" }),
    ).toEqual({
      applied: false,
      reason: "stale-source",
    });
    expect(
      m.applyLifecycle("tab_closed1", { webContentsId: 7 }, { type: "title-updated", title: "x" }),
    ).toEqual({
      applied: false,
      reason: "unknown-tab",
    });
    expect(m.currentRevision).toBe(before);
  });

  test("a favicon fetched for an older document is discarded", () => {
    const { m, tab, source } = live();
    m.applyLifecycle(tab, source, { type: "navigation-committed", url: url("a") });
    const old = m.tab(tab).pageInstanceId;
    m.applyLifecycle(tab, source, { type: "navigation-committed", url: url("b") });
    const icon = "data:image/png;base64,AAAA";
    expect(
      m.applyLifecycle(tab, source, {
        type: "favicon-updated",
        favicon: icon,
        pageInstanceId: old,
      }),
    ).toEqual({
      applied: false,
      reason: "stale-document",
    });
    expect(m.tab(tab).favicon).toBeNull();
    m.applyLifecycle(tab, source, {
      type: "favicon-updated",
      favicon: icon,
      pageInstanceId: m.tab(tab).pageInstanceId,
    });
    expect(m.tab(tab).favicon).toBe(icon);
  });

  test("a failure of a superseded navigation does not mark the new one failed", () => {
    const { m, tab, source } = live();
    m.applyLifecycle(tab, source, { type: "navigation-started", url: url("slow") });
    m.applyLifecycle(tab, source, { type: "navigation-started", url: url("fast") });
    expect(
      m.applyLifecycle(tab, source, {
        type: "load-failed",
        url: url("slow"),
        code: -3,
        description: "ERR_ABORTED",
      }),
    ).toEqual({ applied: false, reason: "superseded" });
    m.applyLifecycle(tab, source, {
      type: "load-failed",
      url: url("fast"),
      code: -102,
      description: "ERR_CONNECTION_REFUSED",
    });
    expect(m.tab(tab)).toMatchObject({
      lifecycle: "failed",
      failure: { code: -102, url: url("fast") },
    });
  });

  test("loading transitions and crash", () => {
    const { m, tab, source } = live();
    m.applyLifecycle(tab, source, { type: "loading-changed", loading: true });
    expect(m.tab(tab)).toMatchObject({ lifecycle: "loading", loading: true });
    m.applyLifecycle(tab, source, { type: "loading-changed", loading: false });
    expect(m.tab(tab)).toMatchObject({ lifecycle: "ready", loading: false });
    m.applyLifecycle(tab, source, { type: "crashed", reason: "crashed" });
    expect(m.tab(tab)).toMatchObject({ lifecycle: "crashed", failure: { kind: "crashed" } });
  });

  test("unbinding returns a loaded tab to unloaded", () => {
    const { m, tab } = live();
    m.bindWebContents(tab, null);
    expect(m.tab(tab).lifecycle).toBe("unloaded");
  });

  test("visits feed recent sites with titles", () => {
    const { m, tab, source } = live();
    m.applyLifecycle(tab, source, { type: "navigation-committed", url: url("a") });
    m.applyLifecycle(tab, source, { type: "title-updated", title: "Alpha" });
    expect(m.snapshot().recentSites[0]).toMatchObject({ url: url("a"), title: "Alpha" });
    m.clearRecentSites();
    expect(m.snapshot().recentSites).toEqual([]);
  });
});

describe("favorites", () => {
  test("add deduplicates by URL; remove; find tab", () => {
    const m = make();
    const a = m.createTab({ url: url("a"), title: "A" });
    const f = m.addFavorite(a);
    expect(m.addFavorite(a)).toBe(f);
    expect(m.findTabForUrl(url("a"))).toBe(a);
    m.removeFavorite(f);
    expect(m.snapshot().favorites).toEqual([]);
    expect(() => m.addFavorite(m.createTab())).toThrow(/web pages/);
  });
});

describe("session persistence", () => {
  test("round-trips organization and restores tabs unloaded", () => {
    const m = make();
    const a = m.createTab({ url: url("a"), title: "A" });
    m.createTab({ url: url("p"), pinned: true });
    const work = m.createSpace("Work");
    m.selectSpace(work);
    m.createTab({ url: url("w") });
    m.selectTab(a);
    m.addFavorite(a);
    const data = persistedSessionSchema.parse(serializeSession(m));
    const restored = BrowserModel.restore(data, sequentialIds());
    const snap = restored.snapshot();
    expect(snap.spaces.map((s) => s.name)).toEqual(["Personal", "Work"]);
    expect(snap.activeSpaceId).toBe(data.activeSpaceId);
    expect(restored.activeTabId).toBe(a);
    expect(snap.tabs.every((t) => t.lifecycle === "unloaded")).toBe(true);
    expect(snap.favorites).toHaveLength(1);
  });

  test("organization mode keeps pinned tabs only", () => {
    const m = make();
    m.createTab({ url: url("a") });
    const p = m.createTab({ url: url("p"), pinned: true });
    const data = selectRestorable(serializeSession(m), "organization");
    expect(data.spaces[0]?.tabs.map((t) => t.id)).toEqual([p]);
  });

  test("rejects corrupt sessions", () => {
    expect(persistedSessionSchema.safeParse({ version: 1, spaces: [] }).success).toBe(false);
    const m = make();
    const data = serializeSession(m);
    const dup = { ...data, spaces: [data.spaces[0], data.spaces[0]] };
    expect(persistedSessionSchema.safeParse(dup).success).toBe(false);
  });
});
