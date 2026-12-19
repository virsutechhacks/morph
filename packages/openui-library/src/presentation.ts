import type { Item } from "@morph/action-engine";
import type { Evidence } from "@morph/contracts";

type Field = Evidence["fields"][number];
export function fieldName(field: Field, index: number) {
  const label = field.labelSource === "markup" && field.label?.trim();
  if (label) return label;
  if (field.url) return "Link";
  if (field.value?.type === "currency") return "Amount";
  if (field.value?.type === "percent") return "Percentage";
  if (field.value?.type === "quantity" && field.value.unit) return field.value.unit;
  return `Field ${index + 1}`;
}

// A standalone connector next to a separator can be captured between links.
export function isSeparator(field: Field) {
  return (
    !field.url &&
    field.value?.number == null &&
    field.labelSource !== "markup" &&
    /^(?:by\s+)?[|·•\s]+$/iu.test(field.text?.trim() ?? "")
  );
}

export function fieldsOf(item: Item) {
  const offset = item.alias.split(".")[1];
  return item.record.fields.flatMap((field, index) => {
    const text = field.text?.trim();
    if (
      (offset !== undefined && Number(offset) !== index) ||
      !text ||
      (offset === undefined && isSeparator(field))
    )
      return [];
    const label = fieldName(field, index);
    return [
      {
        index,
        label,
        generic: field.labelSource !== "markup" && (label === "Link" || /^Field \d+$/.test(label)),
        text,
        url: field.url,
        numeric: field.value?.number != null,
        key: JSON.stringify([label, index]),
      },
    ];
  });
}

export function titleOf(item: Item) {
  const fields = fieldsOf(item);
  return (
    fields.find((f) => f.url && f.url === item.record.reference.target) ??
    fields.find((f) => f.url) ??
    fields.find((f) => !f.numeric && /\p{L}/u.test(f.text)) ??
    fields[0]
  );
}

export function measureOf(item: Item) {
  const offset = Number(item.alias.split(".")[1]);
  const field = item.record.fields[offset];
  const label = field ? fieldName(field, offset) : item.label;
  const lead = titleOf({ ...item, alias: item.alias.split(".")[0] ?? item.alias });
  const subject =
    lead && lead.index !== offset
      ? lead.text
      : (item.record.table?.rowLabel ?? item.record.headings.at(-1));
  return { label, subject: subject || label };
}
