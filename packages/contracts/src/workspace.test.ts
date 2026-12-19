import { expect, test } from "vitest";
import { shellOverlaySchema } from "./browser.js";
import type { ContextPack } from "./context.js";
import { collectionsMatch, itemAlias, memberAlias, workspaceInputSchema } from "./generation.js";
import { workspaceCommandSchema } from "./workspace.js";

const workspaceId = crypto.randomUUID(),
  generationId = crypto.randomUUID();
const ref = (n: number) => ({ tabId: `tab_source${n}`, pageInstanceId: n, navigationEpoch: 0 });
const start = {
  type: "start" as const,
  workspaceId,
  generationId,
  title: "Runtimes",
  objective: "Compare process models",
  sources: [ref(1), ref(2)],
  consent: true as const,
};
test("workspace start requires consent, one to four distinct sources and a short title", () => {
  expect(workspaceCommandSchema.safeParse(start).success).toBe(true);
  expect(workspaceCommandSchema.safeParse({ ...start, consent: false }).success).toBe(false);
  expect(workspaceCommandSchema.safeParse({ ...start, sources: [] }).success).toBe(false);
  expect(
    workspaceCommandSchema.safeParse({ ...start, sources: [1, 2, 3, 4, 5].map(ref) }).success,
  ).toBe(false);
  expect(workspaceCommandSchema.safeParse({ ...start, sources: [ref(1), ref(1)] }).success).toBe(
    false,
  );
  expect(workspaceCommandSchema.safeParse({ ...start, title: " " }).success).toBe(false);
  expect(workspaceCommandSchema.safeParse({ ...start, url: "https://x.test" }).success).toBe(false);
  expect(shellOverlaySchema.parse("workspace")).toBe("workspace");
});
test("item aliases distinguish model evidence from renderer-held collection members", () => {
  expect(itemAlias.safeParse("e12.3").success).toBe(true);
  expect(itemAlias.safeParse("c2:100").success).toBe(true);
  expect(memberAlias.safeParse("c2:101").success).toBe(false);
  expect(memberAlias.safeParse("c9:1").success).toBe(false);
  expect(itemAlias.safeParse("c1").success).toBe(false);
  expect(
    workspaceCommandSchema.safeParse({
      type: "open",
      workspaceId,
      generationId,
      eventId: crypto.randomUUID(),
      alias: "c1:4",
      destination: "target",
    }).success,
  ).toBe(true);
});
test("collection summaries must be anchored by a pack member of the named source", () => {
  const key = (tabId: string) => ({
    sessionId: crypto.randomUUID(),
    snapshotId: crypto.randomUUID(),
    tabId,
    pageInstanceId: 1,
    navigationEpoch: 0,
    captureRevision: 1,
    captureId: `cap_${"1".repeat(32)}`,
  });
  const a = key("tab_aaaaaa"),
    b = key("tab_bbbbbb");
  const member = (k: typeof a, host: string, unit = "record") => ({
    reference: { ...k, blockId: host, unit },
  });
  const pack = {
    sources: [{ key: a }, { key: b }],
    records: [member(a, "ev_host1"), member(b, "ev_host2"), member(b, "ev_head", "block")],
  } as unknown as ContextPack;
  const c = (alias: string, source: number, host: string, available = 5) => ({
    alias,
    source,
    host,
    available,
  });
  expect(collectionsMatch(pack, [c("c1", 1, "ev_host1"), c("c2", 2, "ev_host2")])).toBe(true);
  expect(collectionsMatch(pack, [c("c1", 2, "ev_host1")])).toBe(false);
  expect(collectionsMatch(pack, [c("c2", 1, "ev_host1")])).toBe(false);
  expect(collectionsMatch(pack, [c("c1", 2, "ev_head")])).toBe(false);
  expect(collectionsMatch(pack, [c("c1", 3, "ev_host1")])).toBe(false);
  expect(collectionsMatch(pack, [c("c1", 1, "ev_host1"), c("c2", 1, "ev_host1")])).toBe(false);
  expect(workspaceInputSchema.safeParse({}).success).toBe(false);
});
