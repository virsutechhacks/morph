import { describe, expect, test } from "vitest";
import { dominantType, parseDate, parseNumber, typeValue } from "./values.js";

const pick = (text: string, lang: string | null = "en") => {
  const v = typeValue(text, { lang });
  return [v.type, v.number, v.numberMax, v.unit, v.currency, v.qualifier, v.date, v.flag];
};

describe("numbers", () => {
  test("respects group and decimal separators by language", () => {
    expect(parseNumber("1,234", "en")).toBe(1234);
    expect(parseNumber("1,234", "de")).toBe(1.234);
    expect(parseNumber("1.234,56", "de")).toBe(1234.56);
    expect(parseNumber("1,234.56", null)).toBe(1234.56);
    expect(parseNumber("1 234,56", "fr")).toBe(1234.56);
    expect(parseNumber("1'234.5", "de")).toBe(1234.5);
    expect(parseNumber("12,5", null)).toBe(12.5);
    expect(parseNumber("−3", null)).toBe(-3);
    expect(parseNumber("1,23,45", "en")).toBeNull();
    expect(parseNumber("12 34", "en")).toBeNull();
  });
});

describe("typeValue", () => {
  test("currency with symbols, codes and locale decimals", () => {
    expect(pick("$1,299.00")).toEqual(["currency", 1299, null, null, "$", null, null, null]);
    expect(pick("€12,50", "de")).toEqual(["currency", 12.5, null, null, "EUR", null, null, null]);
    expect(pick("12,50 €", "fr")).toEqual(["currency", 12.5, null, null, "EUR", null, null, null]);
    expect(pick("INR 500")).toEqual(["currency", 500, null, null, "INR", null, null, null]);
    expect(pick("US$ 7")).toEqual(["currency", 7, null, null, "USD", null, null, null]);
  });

  test("percentages, quantities and rounded magnitudes", () => {
    expect(pick("15%")).toEqual(["percent", 15, null, null, null, null, null, null]);
    expect(pick("3.5 GHz")).toEqual(["quantity", 3.5, null, "GHz", null, null, null, null]);
    expect(pick("123 points")).toEqual(["quantity", 123, null, "points", null, null, null, null]);
    expect(pick("12.3k")).toEqual(["number", 12300, null, null, null, "approximate", null, null]);
    expect(pick("5M")).toEqual(["number", 5_000_000, null, null, null, "approximate", null, null]);
    expect(pick("1.")).toEqual(["number", 1, null, null, null, null, null, null]);
  });

  test("qualifiers and ranges are preserved", () => {
    expect(pick("~$5")).toEqual(["currency", 5, null, null, "$", "approximate", null, null]);
    expect(pick("from $10")).toEqual(["currency", 10, null, null, "$", "from", null, null]);
    expect(pick("up to 40%")).toEqual(["percent", 40, null, null, null, "up-to", null, null]);
    expect(pick("1,000+")).toEqual(["number", 1000, null, null, null, "at-least", null, null]);
    expect(pick("$10–$20")).toEqual(["currency", 10, 20, null, "$", "range", null, null]);
    expect(pick("5 to 10 kg")).toEqual(["quantity", 5, 10, "kg", null, "range", null, null]);
    expect(pick("$10 - €20")[0]).toBe("text");
  });

  test("dates are typed only when unambiguous", () => {
    expect(parseDate("2024-03-01")).toBe("2024-03-01");
    expect(parseDate("2024-03-01T10:20:30Z")).toBe("2024-03-01T10:20:30Z");
    expect(parseDate("March 1, 2024")).toBe("2024-03-01");
    expect(parseDate("1 Mar. 2024")).toBe("2024-03-01");
    expect(parseDate("Sept 2023")).toBe("2023-09");
    expect(parseDate("2024-02-30")).toBeNull();
    expect(parseDate("03/04/2024")).toBeNull();
    expect(typeValue("3 hours ago", { datetime: "2024-05-06T07:08:09Z" }).date).toBe(
      "2024-05-06T07:08:09Z",
    );
  });

  test("booleans and plain text", () => {
    expect(pick("✓")[7]).toBe(true);
    expect(pick("No")[7]).toBe(false);
    expect(pick("Version 2")[0]).toBe("text");
    expect(pick("Call 555-0100 today")[0]).toBe("text");
    expect(pick("")[0]).toBe("text");
  });

  test("a column type needs a 60% majority", () => {
    const n = typeValue("1");
    const t = typeValue("x");
    expect(dominantType([n, n, n, t])).toBe("number");
    expect(dominantType([n, t])).toBe("text");
    expect(dominantType([])).toBe("text");
  });
});
