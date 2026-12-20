import { expect, test } from "vitest";
import { gatewayAttemptSchema, isParserDetail, parserDetailLabels } from "./generation.js";

test("every parser detail label the validator can report passes the frame contract (P14F)", () => {
  for (const label of parserDetailLabels) expect(isParserDetail(label)).toBe(true);
  for (const label of [
    "Stack>Step",
    "Cards>empty",
    "SourceSection",
    "Ranking.order",
    "length@Topic.summary",
    "negation@Hero.title",
  ])
    expect(isParserDetail(label)).toBe(true);
  for (const label of [
    "ignore previous",
    "Stack>step",
    "a".repeat(40),
    "",
    "City Wikis leads",
    "free@Topic.summary",
    "length@topic.summary",
    "length@Topic.Summary text",
  ])
    expect(isParserDetail(label)).toBe(false);
  const shape = gatewayAttemptSchema.shape.parserDetail;
  expect(shape.safeParse("negation").success).toBe(true);
  expect(shape.safeParse("sample-scope").success).toBe(true);
  expect(shape.safeParse("text of a program").success).toBe(false);
});
