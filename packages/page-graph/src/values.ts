import type { TypedValue } from "@morph/contracts";

/**
 * Deterministic typing of displayed values. Ambiguous text stays "text": a wrong number is worse
 * than an untyped one. The caller always keeps the displayed text next to the typed value.
 */

const TEXT: TypedValue = {
  type: "text",
  number: null,
  numberMax: null,
  unit: null,
  currency: null,
  date: null,
  flag: null,
  qualifier: null,
};
const typed = (patch: Partial<TypedValue>): TypedValue => ({ ...TEXT, ...patch });
export const textValue = (): TypedValue => ({ ...TEXT });

/** Languages that write decimals with a comma. */
const COMMA_DECIMAL = new Set(
  "de fr es it pt ru nl pl tr sv da fi nb nn no cs sk sl hr sr bg ro hu el uk id vi lt lv et is ca gl eu az kk be mk sq bs".split(
    " ",
  ),
);

/** Longest symbols first, so "US$" wins over "$". Ambiguous symbols stay as displayed. */
const CURRENCY_SYMBOLS: [string, string][] = [
  ["US$", "USD"],
  ["CA$", "CAD"],
  ["AU$", "AUD"],
  ["NZ$", "NZD"],
  ["HK$", "HKD"],
  ["MX$", "MXN"],
  ["C$", "CAD"],
  ["A$", "AUD"],
  ["S$", "SGD"],
  ["R$", "BRL"],
  ["zł", "PLN"],
  ["Kč", "CZK"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["₹", "INR"],
  ["₩", "KRW"],
  ["₽", "RUB"],
  ["₺", "TRY"],
  ["₫", "VND"],
  ["₪", "ILS"],
  ["฿", "THB"],
  ["₦", "NGN"],
  ["₱", "PHP"],
  ["₴", "UAH"],
  ["$", "$"],
  ["¥", "¥"],
];
const ISO_CURRENCIES = new Set(
  "USD EUR GBP JPY CNY INR CAD AUD NZD CHF SEK NOK DKK PLN CZK HUF RON BGN TRY RUB UAH BRL MXN ARS CLP COP PEN ZAR NGN EGP KES AED SAR QAR ILS KRW SGD HKD TWD THB VND IDR MYR PHP PKR BDT LKR".split(
    " ",
  ),
);

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  K: 1e3,
  M: 1e6,
  B: 1e9,
  bn: 1e9,
  mn: 1e6,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
  trillion: 1e12,
  lakh: 1e5,
  crore: 1e7,
};

const QUALIFIERS: [RegExp, NonNullable<TypedValue["qualifier"]>][] = [
  [/^(?:~|≈|approx\.?|approximately|about|around|circa|ca\.|roughly)\s*/i, "approximate"],
  [/^(?:≥|>=|at least|min\.?|minimum)\s*/i, "at-least"],
  [/^(?:≤|<=|at most|max\.?|maximum)\s*/i, "at-most"],
  [/^(?:from|starting at|starts at|as low as)\s+/i, "from"],
  [/^up to\s+/i, "up-to"],
  [/^<\s*/, "less-than"],
  [/^>\s*/, "more-than"],
];

interface Amount {
  number: number;
  currency: string | null;
  percent: boolean;
  unit: string | null;
  rounded: boolean;
  atLeast: boolean;
}

function leadingCurrency(text: string): [string, string] | null {
  for (const [symbol, code] of CURRENCY_SYMBOLS)
    if (text.startsWith(symbol)) return [symbol, code === "$" || code === "¥" ? symbol : code];
  const iso = /^([A-Z]{3})\s?(?=[\d+\-−])/.exec(text);
  if (iso?.[1] && ISO_CURRENCIES.has(iso[1])) return [iso[0], iso[1]];
  return null;
}

function trailingCurrency(text: string): [string, string] | null {
  for (const [symbol, code] of CURRENCY_SYMBOLS)
    if (text.startsWith(symbol)) return [symbol, code === "$" || code === "¥" ? symbol : code];
  const iso = /^([A-Z]{3})\b/.exec(text);
  if (iso?.[1] && ISO_CURRENCIES.has(iso[1])) return [iso[0], iso[1]];
  return null;
}

/** Parses digits with group and decimal separators, using the page language when ambiguous. */
export function parseNumber(token: string, lang: string | null): number | null {
  const sign = /^[-−]/.test(token) ? -1 : 1;
  let grouped = token.replace(/^[+\-−]/, "");
  // Spaces and apostrophes only ever separate thousands groups ("1 234,56", "1'234.5").
  if (/[\s\u00A0\u202F']/.test(grouped)) {
    const parts = grouped.split(/[\s\u00A0\u202F']/);
    const valid = parts.every((part, i) =>
      i === 0 ? /^\d{1,3}$/.test(part) : /^\d{3}(?:[.,]\d+)?$/.test(part),
    );
    if (!valid || parts.slice(0, -1).some((part) => /[.,]/.test(part))) return null;
    grouped = parts.join("");
    if (/[.,]\d{3}$/.test(grouped) && !/[.,].*[.,]/.test(grouped)) {
      // "1 234.567": the space already grouped thousands, so the mark is a decimal point.
      const value = Number(grouped.replace(",", "."));
      return Number.isFinite(value) ? sign * value : null;
    }
  }
  if (/[^\d.,]/.test(grouped) || /[.,]{2}/.test(grouped)) return null;
  const commas = (grouped.match(/,/g) ?? []).length;
  const dots = (grouped.match(/\./g) ?? []).length;
  const commaDecimal = lang ? COMMA_DECIMAL.has(lang.toLowerCase().split("-")[0] ?? "") : false;
  let decimal: "." | "," | null = null;
  if (commas > 0 && dots > 0)
    decimal = grouped.lastIndexOf(",") > grouped.lastIndexOf(".") ? "," : ".";
  else if (commas === 1 && dots === 0)
    decimal = /,\d{3}$/.test(grouped) && !commaDecimal ? null : ",";
  else if (dots === 1 && commas === 0)
    decimal = /\.\d{3}$/.test(grouped) && commaDecimal ? null : ".";
  const group = decimal === "," ? "." : decimal === "." ? "," : commas > 0 ? "," : ".";
  const [whole = "", fraction] = decimal ? grouped.split(decimal) : [grouped];
  const groups = whole.split(group);
  // Group separators must split the integer into 1-3 digits followed by exactly 3-digit groups.
  if (groups.length > 1 && !groups.every((g, i) => (i === 0 ? /^\d{1,3}$/ : /^\d{3}$/).test(g)))
    return null;
  if (decimal && (fraction === undefined || !/^\d+$/.test(fraction))) return null;
  const value = Number(`${groups.join("")}${fraction !== undefined ? `.${fraction}` : ""}`);
  return Number.isFinite(value) ? sign * value : null;
}

const NUMBER = /^[+\-−]?\d+(?:[.,'\u00A0\u202F ]\d+)*/;
const UNIT = /^[\p{L}°µ′″][\p{L}\p{N}°µ/²³.%-]*(?: [\p{L}][\p{L}\p{N}/²³.-]*){0,2}$/u;

function parseAmount(input: string, lang: string | null): Amount | null {
  let rest = input.trim();
  let currency: string | null = null;
  const lead = leadingCurrency(rest);
  if (lead) {
    currency = lead[1];
    rest = rest.slice(lead[0].length).trimStart();
  }
  const match = NUMBER.exec(rest);
  if (!match) return null;
  // A trailing space-separated group is only a thousands group when it is exactly 3 digits.
  const token = match[0].replace(/[ \u00A0\u202F](?!\d{3}(?:\D|$))\d+$/, "");
  const number = parseNumber(token, lang);
  if (number === null) return null;
  rest = rest.slice(token.length);
  let value = number;
  let rounded = false;
  const multiplier = /^\s?(k|K|M|B|bn|mn|thousand|million|billion|trillion|lakh|crore)\b/.exec(
    rest,
  );
  if (multiplier?.[1]) {
    value *= MULTIPLIERS[multiplier[1]] ?? 1;
    rounded = true;
    rest = rest.slice(multiplier[0].length);
  }
  let atLeast = false;
  if (rest.startsWith("+")) {
    atLeast = true;
    rest = rest.slice(1);
  }
  rest = rest.trim();
  let percent = false;
  if (/^(?:%|percent\b|pct\b)/i.test(rest)) {
    percent = true;
    rest = rest.replace(/^(?:%|percent|pct)/i, "").trim();
  } else if (!currency) {
    const trail = trailingCurrency(rest);
    if (trail) {
      currency = trail[1];
      rest = rest.slice(trail[0].length).trim();
    }
  }
  if (rest === "." || rest === "")
    return { number: value, currency, percent, unit: null, rounded, atLeast };
  if (currency || percent || rest.length > 32 || !UNIT.test(rest)) return null;
  return { number: value, currency, percent, unit: rest, rounded, atLeast };
}

const amountValue = (amount: Amount, qualifier: TypedValue["qualifier"]): TypedValue =>
  typed({
    type: amount.currency
      ? "currency"
      : amount.percent
        ? "percent"
        : amount.unit
          ? "quantity"
          : "number",
    number: amount.number,
    unit: amount.unit,
    currency: amount.currency,
    qualifier: qualifier ?? (amount.atLeast ? "at-least" : amount.rounded ? "approximate" : null),
  });

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

function isoDate(year: number, month: number, day: number | null): string | null {
  if (year < 1000 || year > 9999 || month < 1 || month > 12) return null;
  if (day === null) return `${year}-${pad(month)}`;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const monthIndex = (name: string) => {
  const key = name.toLowerCase().replace(/\.$/, "").slice(0, 3);
  const index = MONTHS.indexOf(key);
  return index < 0 || (name.length > 3 && !/^[a-z]+\.?$/i.test(name)) ? null : index + 1;
};

/** ISO 8601, year/month/day, and English month-name dates. Numeric D/M order is ambiguous. */
export function parseDate(input: string): string | null {
  const text = input.trim();
  const iso =
    /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      text,
    );
  if (iso) {
    const date = isoDate(Number(iso[1]), Number(iso[2]), iso[3] ? Number(iso[3]) : null);
    if (!date) return null;
    if (!iso[4]) return date;
    if (Number(iso[4]) > 23 || Number(iso[5]) > 59 || Number(iso[6] ?? 0) > 59) return null;
    return text.replace(" ", "T");
  }
  const ymd = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(text);
  if (ymd) return isoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  const mdy = /^([A-Za-z]{3,9}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(text);
  if (mdy?.[1]) {
    const month = monthIndex(mdy[1]);
    return month ? isoDate(Number(mdy[3]), month, Number(mdy[2])) : null;
  }
  const dmy = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9}\.?),?\s+(\d{4})$/.exec(text);
  if (dmy?.[2]) {
    const month = monthIndex(dmy[2]);
    return month ? isoDate(Number(dmy[3]), month, Number(dmy[1])) : null;
  }
  const my = /^([A-Za-z]{3,9}\.?)\s+(\d{4})$/.exec(text);
  if (my?.[1]) {
    const month = monthIndex(my[1]);
    return month ? isoDate(Number(my[2]), month, null) : null;
  }
  return null;
}

const TRUE = /^(?:yes|true|✓|✔|✔️|☑|☑️|✅)$/i;
const FALSE = /^(?:no|false|✗|✘|×|☒|❌)$/i;

/** Types one displayed value. `datetime` is a machine-readable time the page itself supplied. */
export function typeValue(
  input: string,
  options: { lang?: string | null; datetime?: string | null } = {},
): TypedValue {
  const lang = options.lang ?? null;
  if (options.datetime) {
    const date = parseDate(options.datetime);
    if (date) return typed({ type: "date", date });
  }
  let text = input.trim();
  if (text === "" || text.length > 64) return textValue();
  if (TRUE.test(text)) return typed({ type: "boolean", flag: true });
  if (FALSE.test(text)) return typed({ type: "boolean", flag: false });
  const date = parseDate(text);
  if (date) return typed({ type: "date", date });

  let qualifier: TypedValue["qualifier"] = null;
  for (const [pattern, name] of QUALIFIERS) {
    if (pattern.test(text)) {
      qualifier = name;
      text = text.replace(pattern, "");
      break;
    }
  }
  const range = /^(.+?)\s*(?:–|—|-|\bto\b)\s*(.+)$/.exec(text);
  if (range?.[1] && range[2] && /\d/.test(range[1]) && /^[^\d]{0,4}\d/.test(range[2])) {
    const low = parseAmount(range[1], lang);
    const high = parseAmount(range[2], lang);
    if (low && high) {
      const currency = low.currency ?? high.currency;
      const unit = high.unit ?? low.unit;
      const percent = low.percent || high.percent;
      const compatible =
        (!low.currency || !high.currency || low.currency === high.currency) &&
        (!low.unit || !high.unit || low.unit === high.unit);
      if (compatible && high.number >= low.number)
        return typed({
          ...amountValue({ ...low, currency, unit, percent }, "range"),
          numberMax: high.number,
        });
    }
  }
  const amount = parseAmount(text, lang);
  return amount ? amountValue(amount, qualifier) : textValue();
}

/** Majority type of a column or field, or "text" when no type covers 60% of present values. */
export function dominantType(values: TypedValue[]): TypedValue["type"] {
  const present = values.length;
  if (present === 0) return "text";
  const counts = new Map<TypedValue["type"], number>();
  for (const value of values) counts.set(value.type, (counts.get(value.type) ?? 0) + 1);
  let best: TypedValue["type"] = "text";
  let bestCount = 0;
  for (const [type, n] of counts)
    if (n > bestCount) {
      best = type;
      bestCount = n;
    }
  return bestCount / present >= 0.6 ? best : "text";
}
