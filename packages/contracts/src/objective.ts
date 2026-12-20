import { z } from "zod";

/**
 * Objective requirements (P14D). A deterministic, language-light decomposition of the user's own
 * objective into its meaningful parts, so retrieval can seek evidence for each one and the plan
 * can state which parts the evidence does not support. The text is the user's wording, never
 * model output and never page content.
 */
export const maxRequirements = 5;
export const requirementId = z.string().regex(/^r[1-5]$/);
export const requirementSchema = z.strictObject({
  id: requirementId,
  text: z.string().min(1).max(200),
  /** Content words used for retrieval, lowercase, at most eight. */
  terms: z.array(z.string().min(2).max(64)).min(1).max(8),
});
export type Requirement = z.infer<typeof requirementSchema>;

// Function words, task verbs and references to the page itself carry no retrieval signal on
// their own (P14G: "organize a visit using the information on this page").
const STOP = new Set(
  `a an the and or but of to in on at for from by with about into over under as is are was were be been being it its it's this that these those there their they them his her he she we you your our i me my do does did done how what why where when which who whom whose
   learn learning understand understanding explain explains know show tell give find get see read about overview summary summarize work works working happen happens matter matters
   please can could would should will may might must also just more most much many some any all each every other such than then so very not no yes like
   help organize organise arrange plan planning use using information available page pages site website want need`
    .split(/\s+/)
    .filter(Boolean),
);
/** Lowercase Unicode content words of a phrase, with a naive singular for plural forms. */
export function contentTerms(text: string): string[] {
  const terms: string[] = [];
  for (const word of text
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (word.length < 2 || STOP.has(word)) continue;
    terms.push(word.slice(0, 64));
    // "stages" also finds "stage"; "processes" also finds "process".
    if (/[^s]s$/.test(word) && !/(?:is|us|as|ous)$/.test(word) && word.length > 3)
      terms.push(word.slice(0, -1));
    if (/(?:ss|x|ch|sh)es$/.test(word)) terms.push(word.slice(0, -2));
  }
  return [...new Set(terms)];
}

/**
 * Splits at colons, semicolons, question marks, sentence ends, commas and "and" before a new
 * question word. A single-part objective yields one requirement. A part made only of common
 * words (such as "why it matters") is still a requirement: it retrieves with the objective's
 * subject terms, so it is never silently ignored. At most five remain.
 */
export function objectiveRequirements(objective: string): Requirement[] {
  const parts = objective
    .replace(/\s+/g, " ")
    .split(
      /[:;?!]|\.(?:\s|$)|,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+(?=(?:how|what|why|where|when|which|who|whether|its|their)\b)/i,
    )
    .map((part) => part.trim().replace(/^(?:and|or)\s+/i, ""))
    .filter((part) => /[\p{L}\p{N}]{2,}/u.test(part));
  const subject = contentTerms(objective).slice(0, 4);
  const out: Requirement[] = [];
  for (const part of parts) {
    if (out.length >= maxRequirements) break;
    const own = contentTerms(part).slice(0, 8);
    const words = (part.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).slice(0, 8);
    const terms = own.length ? own : subject.length ? subject : words;
    const text = part.slice(0, 200);
    if (!terms.length || out.some((r) => r.text.toLowerCase() === text.toLowerCase())) continue;
    out.push({ id: `r${out.length + 1}`, text, terms });
  }
  return out;
}

/**
 * The objective Morph uses when it starts without asking (P14E, refined in P14F). It names the
 * page's own subject (its title without site suffixes, else its host) and asks for what suits the
 * page's structure, so a listing is browsed and documentation is learned rather than every page
 * being "explained". Public page metadata only; people can change it through Refine.
 */
export function automaticObjective(
  title: string | null | undefined,
  url: string | null | undefined,
  pageType?: "article" | "listing" | "data" | "code" | "mixed" | "empty",
): string {
  const host = (url ?? "").replace(/^https?:\/\/(?:www\.)?/i, "").split(/[/?#:]/)[0] ?? "";
  const subject =
    (title ?? "")
      .split(/\s+[-–—|·:]\s+/)[0]
      ?.replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) ||
    host ||
    "this page";
  switch (pageType) {
    case "listing":
      return `Browse ${subject}: the notable items, their key details, and how they compare.`;
    case "code":
      return `Learn ${subject}: what it does, its syntax and parameters, and examples.`;
    case "data":
      return `Explore ${subject}: the key figures, what they show, and how they compare.`;
    default:
      return `Understand ${subject}: the main ideas, how it works, and why it matters.`;
  }
}
