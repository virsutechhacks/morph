import { expect, test } from "vitest";
import { fieldName } from "./presentation.js";

test("only explicit labels and verified value types name fields", () => {
  const field = {
    text: "Morgan",
    url: null,
    value: null,
    label: "Author",
    labelSource: "class-name" as const,
  };
  expect(fieldName(field, 3)).toBe("Field 4");
  expect(fieldName({ ...field, labelSource: "generated" }, 3)).toBe("Field 4");
  expect(fieldName({ ...field, labelSource: "markup" }, 3)).toBe("Author");
  expect(fieldName({ ...field, url: "https://example.org/" }, 3)).toBe("Link");
});
