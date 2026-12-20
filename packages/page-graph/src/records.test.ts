import { expect, test } from "vitest";
import { shapeDataset } from "./records.js";

type Raw = Parameters<typeof shapeDataset>[0];
const clean = { text: (v: string) => v.replace(/\s+/g, " ").trim(), link: () => null };
const field = (path: string, label: string, text: string) => ({
  path,
  role: "text" as const,
  label,
  labelSource: "class" as const,
  text,
  href: null,
  datetime: null,
});
const record = (key: string, fields: ReturnType<typeof field>[]) => ({
  key,
  slotKey: null,
  posInSet: null,
  virtualOffset: null,
  fields: [field("0/h3", "name", key), ...fields],
});
const raw = (records: ReturnType<typeof record>[]) => ({ records, truncated: 0 }) as unknown as Raw;
const column = (shaped: ReturnType<typeof shapeDataset>, label: string) =>
  shaped.fields.findIndex((f) => f.label === label);

test("a card variant's field joins the column with its label, never another record's (P14G)", () => {
  const shaped = shapeDataset(
    raw([
      record("a", [field("0/value.price", "price", "$10.00")]),
      record("b", [field("0/value.price", "price", "$12.00")]),
      record("c", [field("0/div.featured/value.price", "price", "$15.00")]),
      record("d", [field("0/value.price", "price", "$9.50")]),
      record("e", []),
    ]),
    clean,
    "en",
  );
  const price = column(shaped, "Price");
  expect(shaped.fields.filter((f) => f.label.startsWith("Price"))).toHaveLength(1);
  expect(shaped.records.map((r) => r.values[price]?.text ?? null)).toEqual([
    "$10.00",
    "$12.00",
    "$15.00",
    "$9.50",
    null,
  ]);
});

test("two fields with one label in the same record stay apart (P14G)", () => {
  const shaped = shapeDataset(
    raw([
      record("a", [field("0/value.price", "price", "$10.00")]),
      record("b", [
        field("0/value.price", "price", "$12.00"),
        field("0/s/value.price", "price", "$20.00"),
      ]),
      record("c", [field("0/value.price", "price", "$9.00")]),
    ]),
    clean,
    "en",
  );
  const b = shaped.records[1];
  expect(shaped.fields.filter((f) => f.label.startsWith("Price"))).toHaveLength(2);
  expect(b?.values.map((v) => v?.text).filter(Boolean)).toEqual(["b", "$12.00", "$20.00"]);
});
