import type { ContextPack, MorphEvent } from "@morph/contracts";
import { expect, test } from "vitest";
import { pageKey, rememberedProfile, rememberProfile, semanticProfile } from "./layout-profile";

const image = { kind: "image", region: "main", instructionLike: false } as const;
const pack = (images: number) =>
  ({
    records: Array.from({ length: images }, (_, i) => ({
      ...image,
      text: `Figure ${i}`,
      headings: [],
      fields: [],
      reference: { presence: "present" },
      media: { src: `https://upload.example.org/${i}.png`, caption: null, alt: null },
    })),
  }) as unknown as ContextPack;
type Intent = NonNullable<MorphEvent["intent"]>;
const intent = (extra: Partial<Intent>) =>
  ({
    pageKind: "article",
    presentation: "exploration",
    groups: [],
    interactions: [],
    relationships: [],
    uncertainty: [],
    unsupported: [],
    ...extra,
  }) as Intent;

test("page keys hash origin and path, never revealing the address", () => {
  const key = pageKey("https://en.wikipedia.org/wiki/Photosynthesis?x=1#top");
  expect(key).toBe(pageKey("https://en.wikipedia.org/wiki/Photosynthesis"));
  expect(key).not.toContain("wikipedia");
  expect(pageKey("https://en.wikipedia.org/wiki/Pluto")).not.toBe(key);
  expect(pageKey("not a url")).toBeNull();
});

test("semantic geometry follows what is known: nothing, then the pack, then the plan", () => {
  expect(semanticProfile(undefined, undefined).blocks.map((b) => b.kind)).toEqual([
    "hero-media",
    "section",
    "media",
  ]);
  expect(semanticProfile(pack(0), undefined).blocks[0]?.kind).toBe("hero");
  const process = semanticProfile(
    pack(3),
    intent({ pattern: "explainer", stages: ["e1", "e2", "e3"], media: ["m1", "m2"] }),
  );
  expect(process.blocks.map((b) => b.kind)).toEqual(["hero-media", "process", "media", "explorer"]);
  expect(process.blocks[1]?.count).toBe(3);
  expect(
    semanticProfile(
      pack(1),
      intent({
        pattern: "comparison",
        coverage: [{ requirement: "r1", status: "partial", evidence: [] }],
      }),
    ).blocks.map((b) => b.kind),
  ).toEqual(["hero-media", "cards", "coverage"]);
});

test("remembered profiles hold structure only and reject anything else", () => {
  const url = "https://example.org/article";
  expect(rememberedProfile(url)).toBeNull();
  rememberProfile(url, { version: 1, blocks: [{ kind: "hero-media", height: 420 }] });
  expect(rememberedProfile(`${url}?again`)).toEqual({
    version: 1,
    blocks: [{ kind: "hero-media", height: 420 }],
  });
  const other = "https://example.org/other";
  rememberProfile(other, { version: 1, blocks: [{ kind: "script" }] } as never);
  rememberProfile(other, { version: 1, blocks: [] });
  // Neither invalid profile was stored; the page falls back to the site's valid structure.
  expect(rememberedProfile(other)).toEqual({
    version: 1,
    blocks: [{ kind: "hero-media", height: 420 }],
  });
  expect(rememberedProfile("https://unrelated.example.net/x")).toBeNull();
});

test("a compatible page of the same site reuses the latest structure, never another site's", () => {
  rememberProfile("https://en.example.org/wiki/Photosynthesis", {
    version: 1,
    blocks: [
      { kind: "hero-media", height: 400 },
      { kind: "process", count: 4 },
    ],
  });
  expect(rememberedProfile("https://en.example.org/wiki/Pluto")?.blocks[1]).toEqual({
    kind: "process",
    count: 4,
  });
  expect(rememberedProfile("https://other.example.net/wiki/Pluto")).toBeNull();
});

test("layouts are remembered per objective and per task on a site (P14G)", () => {
  const url = "https://example.org/kyoto";
  const learn = { objective: "Understand the districts", task: "understand" };
  const plan = { objective: "Organize a two-day visit", task: "plan" };
  rememberProfile(url, { version: 1, blocks: [{ kind: "explorer", count: 5 }] }, learn);
  // The same objective (in any spacing or case) gets the same layout; another objective does not.
  expect(
    rememberedProfile(url, { objective: "  understand THE districts " })?.blocks[0]?.kind,
  ).toBe("explorer");
  // Before its plan, a new objective may open with the page's latest shape, provisionally; once
  // the task is known, another objective's layout is never used.
  expect(rememberedProfile(url, { objective: plan.objective })?.blocks[0]?.kind).toBe("explorer");
  expect(rememberedProfile(url, plan)).toBeNull();
  rememberProfile(url, { version: 1, blocks: [{ kind: "cards", count: 4 }] }, plan);
  expect(rememberedProfile(url, plan)?.blocks[0]?.kind).toBe("cards");
  expect(rememberedProfile(url, learn)?.blocks[0]?.kind).toBe("explorer");
  // A compatible page of the same site reuses the structure of the same task only.
  const other = "https://example.org/osaka";
  expect(
    rememberedProfile(other, { objective: "Plan a weekend", task: "plan" })?.blocks[0]?.kind,
  ).toBe("cards");
  expect(rememberedProfile(other, { objective: "Plan a weekend", task: "compare" })).toBeNull();
  expect(
    semanticProfile(undefined, intent({ task: "plan", pattern: "explainer" })).blocks.map(
      (b) => b.kind,
    ),
  ).toEqual(["hero-media", "cards"]);
});
