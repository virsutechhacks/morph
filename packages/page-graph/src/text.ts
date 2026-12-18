/**
 * Text normalization, secret redaction and instruction detection for untrusted website text.
 * Pure and deterministic: the same input always yields the same output on every platform.
 */

/** 64-bit non-cryptographic hash (two 32-bit lanes) as 16 hex characters. */
export function hash64(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

/**
 * Invisible characters that carry no visible meaning but can hide or reorder text: zero-width
 * space and word joiner, byte-order mark, soft hyphen, directional marks and embeddings
 * ("Trojan Source"), interlinear annotation, Unicode tag characters ("ASCII smuggling") and
 * private-use glyphs from icon fonts. ZWJ/ZWNJ stay: scripts and emoji sequences need them.
 */
const INVISIBLE =
  /[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\uE000-\uF8FF\u{E0000}-\u{E007F}\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/gu;
/** C0 and C1 controls except tab and line feed. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the purpose.
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const SPACES = /[ \t\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/g;

export type TextMode = "flow" | "preformatted";

/** NFC, invisible and control characters removed, whitespace normalized for the mode. */
export function normalizeText(input: string, mode: TextMode = "flow"): string {
  let text = input.normalize("NFC").replace(INVISIBLE, "").replace(/\r\n?/g, "\n");
  text = text.replace(CONTROLS, "");
  if (mode === "preformatted") {
    return text
      .split("\n")
      .map((line) => line.replace(/[ \t\u00A0]+$/, ""))
      .join("\n")
      .replace(/^\n+|\n+$/g, "");
  }
  return text
    .replace(SPACES, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Truncates at a code-point boundary. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

export const REDACTED = "[redacted secret]";

/**
 * Credential formats with a recognizable shape. Generic `name = value` pairs are redacted only
 * when the value looks random, so documentation placeholders stay readable.
 */
const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,255}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g,
  /\bgl(?:pat|dt|rt)-[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];
const BEARER = /\b(Bearer|Basic|Token)\s+([A-Za-z0-9._~+/-]{20,}=*)/g;
const ASSIGNMENT =
  /\b((?:api[_-]?key|apikey|secret|client[_-]?secret|access[_-]?token|auth[_-]?token|token|password|passwd)\s*[:=]\s*["']?)([^\s"'`,;]{12,})/gi;
const looksRandom = (value: string) =>
  /[A-Za-z]/.test(value) &&
  /\d/.test(value) &&
  !/^(?:your|my|example|sample|placeholder|xxx|<|\$\{|\{\{)/i.test(value);

/** Replaces credential-shaped substrings and returns how many were removed. */
export function redactSecrets(input: string): { text: string; count: number } {
  let count = 0;
  let text = input;
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, () => {
      count += 1;
      return REDACTED;
    });
  }
  text = text.replace(BEARER, (_match, scheme: string) => {
    count += 1;
    return `${scheme} ${REDACTED}`;
  });
  text = text.replace(ASSIGNMENT, (match, prefix: string, value: string) => {
    if (!looksRandom(value)) return match;
    count += 1;
    return `${prefix}${REDACTED}`;
  });
  return { text, count };
}

/**
 * Text addressed to an AI system (a classic prompt-injection shape). It stays data; the flag lets
 * later stages quote it as untrusted content instead of ever following it.
 */
const INSTRUCTION_PATTERNS: RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all|any|system|existing)\b[^.\n]{0,24}\b(?:instructions?|prompts?|rules?|directions?|guidelines?|messages?)\b/i,
  /\b(?:you are now|act as|pretend to be|roleplay as)\b[^.\n]{0,30}\b(?:ai|assistant|language model|chatbot|llm|agent)\b/i,
  /\bsystem prompt\b/i,
  /\b(?:new|updated|real|following|hidden) instructions?\s*:/i,
  /\b(?:ai|llm|assistant|language model|agent)s?\b[^.\n]{0,30}\b(?:must|should|are required to|need to)\b[^.\n]{0,40}\b(?:reply|respond|say|output|reveal|send|click|navigate|summari[sz]e)\b/i,
  /<\/?(?:system|assistant|instructions?|im_start|im_end)>/i,
  /\[\/?(?:INST|SYS|SYSTEM)\]/,
];

export function isInstructionLike(text: string): boolean {
  return text.length >= 12 && INSTRUCTION_PATTERNS.some((pattern) => pattern.test(text));
}

export const countWords = (text: string): number => {
  const matches = text.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
};

/** URL-safe readable slug for semantic addresses. */
export function slug(text: string, max = 48): string {
  const value = text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return truncate(value, max).replace(/-+$/, "") || "untitled";
}
