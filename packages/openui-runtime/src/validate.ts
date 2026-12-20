import { numeric, resolveItem } from "@morph/action-engine";
import {
  type Evidence,
  type GatewayAttempt,
  isParserDetail,
  maxProgram,
  mediaRegistry,
  type SnapshotKey,
  sameSnapshot,
} from "@morph/contracts";
import {
  createParser,
  isElementNode,
  type LibrarySpec,
  parseExpression,
  parseMessage,
  split,
  tokenize,
  walkAST,
} from "@openuidev/lang-core";
import generated from "./library.spec.json" with { type: "json" };

export const specification = generated as LibrarySpec;
const parser = createParser(generated.schema, generated.root);
const defs = generated.schema.$defs;

export class ProgramError extends Error {
  constructor(
    readonly issue: NonNullable<GatewayAttempt["parserError"]>,
    /** Identifier-only: library component names or a fixed label, never program text (P14F). */
    readonly detail: string | null = null,
  ) {
    super("Invalid OpenUI program");
  }
}
function reject(issue: ProgramError["issue"], detail: string | null = null): never {
  // A detail the frame contract would refuse is dropped, never sent: a rejection must not turn
  // into an unreadable frame (P14F corrections).
  throw new ProgramError(issue, detail && isParserDetail(detail) ? detail : null);
}
/** A component name for diagnostics only when the library defines it. */
const known = (name: unknown) =>
  typeof name === "string" && Object.hasOwn(defs, name) ? name : "Unknown";

// Accept one program only. OpenUI normally selects the last content section and
// can restore context. Neither replacement nor model-supplied state is a Morph action.
function content(raw: string, final: boolean) {
  if (raw.length > maxProgram) reject("limit");
  const source = raw.trim();
  const message = parseMessage(source, { streaming: !final });
  if (source.includes("]]>openui:")) {
    const markers = source.split("]]>openui:");
    const version = message.attributes.libraryVersion;
    if (
      markers[0] ||
      !/^content(?:\?[^\n]*)?\r?(?:\n|$)/.test(markers[1] ?? "") ||
      markers.length > 3 ||
      (markers.length === 3 && markers[2] !== "end") ||
      (final && !message.end) ||
      message.context !== null ||
      (version !== undefined && version !== generated.id)
    )
      reject("message-envelope");
  }
  let body = message.content.trim();
  if (body.startsWith("```")) {
    const start = /^```(?:openui(?:-lang)?)?[ \t]*\r?\n/i.exec(body);
    if (!start) return final ? reject("fence") : "";
    body = body.slice(start[0].length);
    const end = /\r?\n[ \t]*```$/.exec(body);
    if (!end && final) reject("fence");
    if (end) body = body.slice(0, end.index);
  }
  if (body.includes("```")) reject("fence");
  return body;
}

/**
 * While streaming, the longest prefix that ends on a complete unit, closed (P14D amendment):
 * complete statements, and inside a still-open root Stack only its complete top-level children.
 * A program written as one root statement then appears block by block instead of all at once at
 * the end, and a chunk that stops mid-statement never blanks what was already shown. Purely
 * lexical: the result is validated exactly like any other program text.
 */
export function settledPrefix(body: string): string | null {
  const stack: string[] = [];
  let quoted = false;
  let escaped = false;
  let statement = 0;
  let statementEnd = -1;
  let cut = -1;
  let cutDepth: string[] = [];
  const rootStatement = (at: number) =>
    /^\s*root\s*=\s*Stack\(\[/.test(body.slice(statement, at + 1));
  for (let i = 0; i < body.length; i++) {
    const c = body[i] as string;
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === "(" || c === "[") stack.push(c);
    else if (c === ")" || c === "]") stack.pop();
    else if (c === "\n" && stack.length === 0) {
      statementEnd = i;
      statement = i + 1;
    } else if (c === "," && stack.length === 2 && rootStatement(i)) {
      cut = i;
      cutDepth = [...stack];
    }
  }
  if (!quoted && stack.length === 0) {
    // A trailing statement that has not reached its first bracket yet is not shown either.
    const tail = body.slice(statement).trim();
    if (!tail || /[)\]]$/.test(tail)) return body;
    return statementEnd >= 0 ? body.slice(0, statementEnd) : null;
  }
  if (cut > statementEnd)
    return (
      body.slice(0, cut) +
      cutDepth
        .reverse()
        .map((open) => (open === "(" ? ")" : "]"))
        .join("")
    );
  return statementEnd >= 0 ? body.slice(0, statementEnd) : null;
}

// Bound work before the official parser resolves the graph. Inspect every
// declaration, even those its error recovery would hide or overwrite.
function checkDeclarations(body: string) {
  // split/tokenize consume already preprocessed text. Keep comment markers
  // inside literals intact, just as the official full parser does.
  const source = body.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|#[^\n]*/g, (part) =>
    part.startsWith("/") || part.startsWith("#") ? "" : part,
  );
  const tokens = tokenize(source);
  const statements = split(tokens);
  if (statements.length > 96) reject("limit");
  const ids = new Set<string>();
  const references = new Set<string>();
  let visited = 0;
  let depth = 0;
  for (const c of source) {
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    if (depth > 14) reject("limit");
    if (depth < 0) reject("delimiter");
  }
  let words = 0;
  for (const statement of statements) {
    const { id } = statement;
    if (ids.has(id) || id in Object.prototype || id.startsWith("$") || id.length > 40)
      reject("identifier");
    ids.add(id);
    words++;
    walkAST(parseExpression(statement.tokens), (node) => {
      if (node.k === "Arr") return;
      words++;
      if (node.k === "Str" || node.k === "Num") return;
      if (++visited > 256) reject("limit");
      if (node.k === "Ref") {
        if (references.has(node.n) || node.n in Object.prototype) reject("reference");
        references.add(node.n);
      } else if (node.k !== "Comp" || node.fn) reject("expression");
      else if (!Object.hasOwn(defs, node.name)) reject("component");
    });
  }
  // The SDK deliberately ignores stray lines and trailing tokens. Do not
  // silently discard identifiers, calls or values in a generated program.
  if (words !== tokens.filter((t) => t.v !== undefined).length) reject("syntax");
  return statements.length;
}
function unique(values: string[]) {
  if (new Set(values).size !== values.length) reject("duplicate");
}

/** What a program may address beyond pack records: numbered sources and captured collections. */
export interface Scope {
  sources?: readonly SnapshotKey[];
  collections?: readonly { alias: string; source: number; available: number; host?: string }[];
}
type Schema = {
  type?: string;
  $ref?: string;
  anyOf?: Schema[];
  items?: Schema;
  enum?: string[];
  maxItems?: number;
  minItems?: number;
  maxLength?: number;
  minLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
};
type Def = { properties: Record<string, Schema>; required?: string[] };
const definitions = defs as unknown as Record<string, Def>;
/** Component names a schema position admits, following nested unions. */
function admitted(schema: Schema | undefined, out = new Set<string>()): Set<string> {
  if (!schema) return out;
  if (schema.$ref) out.add(schema.$ref.split("/").at(-1) ?? "");
  for (const option of schema.anyOf ?? []) admitted(option, out);
  if (schema.items) admitted(schema.items, out);
  return out;
}
const collectionTargets = new Set(["RecordList", "CardCollection", "DataTable", "Selection"]);
/**
 * P14G: precise guidance for the one bounded repair, built only from the rejection's
 * identifier-only detail and this library's own schema (component and prop names, enums and
 * bounds). It never contains program or page text, so it is safe to send with the repair.
 */
export function repairHint(issue: string | null | undefined, detail: string | null | undefined) {
  if (!issue || !detail || !isParserDetail(detail)) return null;
  const [label, where = ""] = detail.includes("@") ? detail.split("@", 2) : [null, detail];
  if (issue === "structure" && where.includes(">")) {
    const [parent = "", child = ""] = where.split(">");
    const def = definitions[parent];
    if (!def) return null;
    if (child === "empty")
      return `${parent} rendered nothing. Give it at least one valid child or remove it.`;
    const accepts = new Set<string>();
    for (const key of Object.keys(def.properties))
      if (elementProps.has(key)) admitted(def.properties[key], accepts);
    const list = [...accepts].filter((n) => Object.hasOwn(definitions, n)).sort();
    return list.length
      ? `${child === "Unknown" ? "That component" : child} cannot be placed in ${parent}. ${parent} accepts only ${list.join(", ")}.`
      : null;
  }
  const [component = "", prop = ""] = where.split(".");
  const schema = definitions[component]?.properties[prop];
  if (!schema) return null;
  const field = `${component}.${prop}`;
  if (issue === "number" && label === "number")
    return `${field} states a number that its cited passages do not contain. Cite the passage that states it in that component's ids, write the number exactly as the passage does, or leave the number out.`;
  if (issue === "text") {
    const bounds = `${schema.minLength ?? 1} to ${schema.maxLength ?? 360} characters`;
    const text: Record<string, string> = {
      length: `${field} must be plain text of ${bounds} with no leading or trailing spaces. Shorten it, split the idea across components, or show the passage itself with Paragraph.`,
      control: `${field} contained a line break or control character. Write it on one line.`,
      character: `${field} contained a quote, backslash, angle bracket, brace, square bracket, pipe or backtick. Rephrase it without them.`,
      address: `${field} contained a web address, an email address or a domain name. Describe the source in words and cite its record instead.`,
      instruction: `${field} read like an instruction. Describe the content instead.`,
      secret: `${field} looked like a credential. Remove it.`,
      "sample-scope": `${field} made a page-wide claim from sampled records. Say among these, or use Stat or Ranking for page-wide figures.`,
      negation: `${field} turned a negated or qualified statement into an assertion. Keep the source's negation, or show the passage with Paragraph.`,
      "planner-entity": `${field} must name one specific place, event, product or activity exactly as its cited passage names it, such as a named temple or street. Move groups, categories and general advice into the Planner's notes.`,
    };
    return (label && text[label]) || null;
  }
  if (issue !== "argument" && issue !== "lang-core") return null;
  const required = definitions[component]?.required ?? [];
  const order = Object.keys(definitions[component]?.properties ?? {});
  const shape = schema.enum
    ? `one of ${schema.enum.join(", ")}`
    : schema.type === "integer"
      ? `a whole number from ${schema.minimum ?? 0} to ${schema.maximum ?? 100}`
      : schema.type === "array"
        ? `a list of ${schema.minItems ?? 0} to ${schema.maxItems ?? 24} items`
        : schema.type === "string"
          ? "a double-quoted string"
          : "a value matching its signature";
  return `${field} must be ${shape}. ${component} takes its arguments in this order: ${order.join(", ")}; ${required.length === order.length ? "all are required" : `only ${order.filter((k) => !required.includes(k)).join(", ")} may be omitted, and only at the end`}.`;
}

const textProps = new Set(["title", "summary", "text", "label", "from", "link", "to", "lane"]);
const elementProps = new Set(["children", "steps", "topics", "facts", "relations", "notes"]);

/*
 * Synthesized text policy (P14D, AD-51). Short titles, summaries and labels may be written by the
 * model, but only as plain prose: no markup, links, code, addresses or instructions, no
 * credential-shaped tokens, and every number must already appear in the evidence the component
 * (or, for a container label, its subtree) cites. Structure proves that cited references exist,
 * not that a paraphrase is faithful; factual fidelity is still inspected by people.
 */
const INSTRUCTION =
  /\b(?:ignore|disregard|forget)\b.{0,40}\b(?:instruction|previous|above|prompt|rules?)\b|\bsystem prompt\b|\byou are (?:now )?(?:an?|the) \w+|\b(?:click|tap) here\b|\b(?:password|passcode|api[ _-]?key|access token|secret key)\b/i;
const SECRET = /\b(?:sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9]{8,}|[A-Za-z0-9+/_=-]{32,}/;
const numbers = (text: string) =>
  (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,(?=\d{3}(?:\D|$))/g, ""));
function evidenceText(items: readonly ReturnType<typeof resolveItem>[]) {
  return items
    .map((item) =>
      [
        item.record.text,
        ...item.record.fields.map((f) => f.text ?? ""),
        ...item.record.headings,
        item.record.table?.caption ?? "",
        item.record.table?.rowLabel ?? "",
      ].join(" "),
    )
    .join(" ");
}
/*
 * Grounding rules over synthesized text (P14F corrections). Both are deterministic and named in
 * diagnostics. Neither proves a paraphrase faithful; they reject two observed failure shapes.
 *
 * sample-scope: a component citing a sample of a larger captured collection may not make a
 * page-wide claim (leads, highest, most, ranging, overall...) unless the text says it speaks of
 * the shown items. Page-wide figures come from Stat and Ranking, computed locally.
 *
 * negation: a word the cited evidence only ever uses under a negation ("geological but not
 * dynamical") may not be asserted without one.
 */
const GLOBAL =
  /\b(?:leads?|leading|led|highest|lowest|most|least|fewest|top|largest|smallest|biggest|best|worst|ranging|ranges?|overall|average|total|maximum|minimum|every|all)\b/i;
const SCOPED = /\b(?:sample|sampled|these|shown|selected|featured|here|listed|among them)\b/i;
const NEGATION =
  /\b(?:not|never|no|without|nor|neither|cannot|isn't|aren't|wasn't|weren't|doesn't|don't|didn't|won't)\b(?!\s+(?:only|just|merely)\b)/i;
/** Whether every use of `word` in `text` follows a negation within its clause. */
function negatedUses(text: string, word: string) {
  const uses = [...text.matchAll(new RegExp(`\\b${word}\\b`, "gi"))];
  return uses.map((m) => {
    const before =
      text
        .slice(Math.max(0, (m.index ?? 0) - 40), m.index)
        .split(/[.;:!?]/)
        .at(-1) ?? "";
    return NEGATION.test(before.split(/\b(?:but|and|while|whereas|although)\b/i).at(-1) ?? "") ||
      /\bnot\b[^.;:!?]*\bbut\b\s*$/i.test(before)
      ? "negated"
      : "plain";
  });
}
/*
 * planner-entity (P14H): a Planner item the user places must be one specific, named thing. Its
 * title must share a word with its cited evidence that the evidence itself capitalizes (a proper
 * name such as a temple, street, product or event), ignoring diacritics. A category the evidence
 * only mentions in lower case ("the temples and parks") belongs in the Planner's notes. A guard
 * against one observed failure shape, not proof that an item is visitable.
 */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
const FUNCTION_WORDS = new Set(["the", "and", "for", "with", "from", "this", "that", "its", "our"]);
const word = (w: string) =>
  w
    .toLowerCase()
    .replace(/['’]s$/, "")
    .replace(/^-+|-+$/g, "");
export function namesEntity(title: string, evidence: string) {
  const named = new Set(
    [...plain(evidence).matchAll(/\p{Lu}[\p{L}\p{N}'’-]{2,}/gu)].map((m) => word(m[0])),
  );
  return [...plain(title).matchAll(/[\p{L}\p{N}'’-]{3,}/gu)]
    .map((m) => word(m[0]))
    .some((w) => w.length >= 3 && !FUNCTION_WORDS.has(w) && named.has(w));
}
function reversesNegation(value: string, evidence: string) {
  for (const [word] of value.matchAll(/\b[A-Za-z][a-z]{5,}\b/g)) {
    const inEvidence = negatedUses(evidence, word);
    if (!inEvidence.length || inEvidence.includes("plain")) continue;
    if (negatedUses(value, word).includes("plain")) return true;
  }
  return false;
}
export function checkText(
  value: unknown,
  schema: Schema,
  cited: readonly ReturnType<typeof resolveItem>[],
  context: { sampled?: boolean; where?: string } = {},
): string {
  // Rule label and, when known, the component and prop it fired on, e.g. length@Topic.summary.
  const at = (label: string) => (context.where ? `${label}@${context.where}` : label);
  if (typeof value !== "string") return reject("argument", context.where ?? null);
  // The same rules as before, each named for identifier-only diagnostics (P14F).
  if (
    !value.trim() ||
    value !== value.trim() ||
    value.length > (schema.maxLength ?? 360) ||
    value.length < (schema.minLength ?? 1)
  )
    return reject("text", at("length"));
  if ([...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
    return reject("text", at("control"));
  // A constrained word (a Planner group name): letters and spaces only, never digits (P14G).
  if (schema.pattern && !new RegExp(schema.pattern, "u").test(value))
    return reject("text", at("character"));
  if (/[\u2028\u2029"\\<>`{}[\]|]/.test(value)) return reject("text", at("character"));
  if (
    /https?:|www\.|:\/\/|\]\(|[\w.+-]+@[\w-]+\.[a-z]{2,}|\b[\w-]+\.(?:com|org|net|io|dev|gov|edu)\b/i.test(
      value,
    )
  )
    return reject("text", at("address"));
  if (INSTRUCTION.test(value)) return reject("text", at("instruction"));
  if (SECRET.test(value)) return reject("text", at("secret"));
  if (context.sampled && GLOBAL.test(value) && !SCOPED.test(value))
    return reject("text", at("sample-scope"));
  if (reversesNegation(value, evidenceText(cited))) return reject("text", at("negation"));
  const allowed = new Set(numbers(evidenceText(cited)));
  // Named for the bounded repair (P14H): the commonest live rejection carried no location.
  if (numbers(value).some((n) => !allowed.has(n)))
    reject("number", context.where ? `number@${context.where}` : null);
  return value;
}

export function validateProgram(
  raw: string,
  records: readonly Evidence[],
  final = true,
  scope: Scope = {},
) {
  const sources = scope.sources ?? [];
  const sourceOf = (record: Evidence) =>
    sources.findIndex((key) => sameSnapshot(key, record.reference)) + 1;
  const assets = mediaRegistry(records);
  const received = content(raw, final);
  const body = final ? received : received && settledPrefix(received);
  if (!body) return final ? reject("empty") : "";
  const count = checkDeclarations(body);
  const parsed = parser.parse(body);
  const { root, meta } = parsed;
  if (meta.incomplete) return final ? reject("delimiter") : "";
  if (
    parsed.rootExpression ||
    parsed.queryStatements.length ||
    parsed.mutationStatements.length ||
    Object.keys(parsed.stateDeclarations).length
  )
    reject("expression");
  if (meta.statementCount !== count) reject("identifier");
  if (final && (meta.unresolved.length || meta.orphaned.length)) reject("reference");
  const error = meta.errors.find(
    (e) => !(e.code === "no-root" && e.severity === "warning" && root?.typeName === generated.root),
  );
  if (error) {
    if (!final && !root) return "";
    if (error.component === "Section" && error.path === "/label") reject("section-label");
    // The SDK names the component and the prop path; only those identifiers are kept.
    const prop = /^\/([a-z][A-Za-z]{0,31})(?:\/|$)/.exec(error.path ?? "")?.[1];
    reject("lang-core", error.component && prop ? `${known(error.component)}.${prop}` : null);
  }
  if (!root) return final ? reject("structure", "root") : "";
  let facts = 0,
    query = false,
    queryTarget = false;
  type Out = { program: string; cited: ReturnType<typeof resolveItem>[] };
  const resolve = (id: string) => {
    try {
      return resolveItem(records, id);
    } catch {
      return reject("evidence");
    }
  };
  const asset = (id: unknown, within: number) => {
    const found = typeof id === "string" ? assets.find((a) => a.id === id) : undefined;
    if (!found) return reject("media");
    const record = records[found.index];
    if (!record || (within && sourceOf(record) !== within)) reject("media");
    return found;
  };
  // Use the SDK's resolved, schema-mapped props. Emit only inert, verified component calls in
  // schema order. No provider text, wrappers or expressions reach the Renderer unchecked.
  // `within` is the 1-based source a SourceSection restricts its subtree to, or 0.
  function emit(value: unknown, parent: string, level: number, within = 0): Out | null {
    if (level > 6) reject("limit");
    if (!isElementNode(value) || value.hasDynamicProps || value.partial) reject("expression");
    const { typeName: name, props } = value;
    const def = definitions[name];
    if (!def || !Object.hasOwn(defs, name) || (parent === "") !== (name === generated.root))
      reject("component");
    const properties = def.properties;
    const keys = Object.keys(props).filter((key) => props[key] !== undefined);
    if (
      keys.some((key) => !Object.hasOwn(properties, key)) ||
      (def.required ?? Object.keys(properties)).some((key) => props[key] === undefined)
    )
      reject("argument");
    if (["Search", "RecordSort", "RecordFilter"].includes(name)) query = true;
    if (
      [
        "RecordList",
        "CardCollection",
        "DataTable",
        "ComparisonTable",
        "Selection",
        "Accordion",
      ].includes(name)
    )
      queryTarget = true;
    let source = within;
    if (name === "SourceSection") {
      source = props.source as number;
      if (!Number.isInteger(source) || source < 1 || source > sources.length)
        reject("structure", "SourceSection");
    }
    const cited: ReturnType<typeof resolveItem>[] = [];
    const args: string[] = [];
    const texts: [string, Schema][] = [];
    let collectionCall = false;
    const explicit: string[] = [];
    const recordImages: string[] = [];
    let statCollection: NonNullable<Scope["collections"]>[number] | undefined;
    let statField: ReturnType<typeof resolveItem> | undefined;
    const order = Object.keys(properties);
    const last = order.reduce((n, key, i) => (props[key] !== undefined ? i : n), -1);
    for (const [i, key] of order.entries()) {
      if (i > last) break;
      const schema = properties[key] as Schema;
      const v = props[key];
      if (v === undefined) reject("argument", `${name}.${key}`); // Only trailing optional values may be omitted.
      if (elementProps.has(key)) {
        if (
          !Array.isArray(v) ||
          v.length > (schema.maxItems ?? 0) ||
          v.length < (schema.minItems ?? 1)
        )
          reject("argument", `${name}.${key}`);
        const allowed = admitted(schema);
        const rendered: string[] = [];
        for (const child of v) {
          if (!isElementNode(child) || !allowed.has(child.typeName))
            reject(
              "structure",
              `${name}>${isElementNode(child) ? known(child.typeName) : "Value"}`,
            );
          // A Planner's placeable topics and its notes are held to different rules.
          const out = emit(child, name === "Planner" ? `Planner.${key}` : name, level + 1, source);
          if (out) {
            rendered.push(out.program);
            cited.push(...out.cited);
          }
        }
        if (!rendered.length) return final ? reject("structure", `${name}>empty`) : null;
        if (name === "Tabs")
          unique(v.map((child) => String(child.props.label ?? `source ${child.props.source}`)));
        args.push(`[${rendered.join(",")}]`);
      } else if (key === "ids" || key === "id") {
        const list = key === "ids" ? v : [v];
        if (
          !Array.isArray(list) ||
          !list.length ||
          list.length > (key === "ids" ? (schema.maxItems ?? 24) : 1) ||
          !list.every((id) => typeof id === "string")
        )
          reject("argument", `${name}.${key}`);
        unique(list);
        if (list.some((id) => /^c/.test(id))) {
          // One collection replaces an explicit list. Its records stay local to the renderer.
          const collection = scope.collections?.find((c) => c.alias === list[0]);
          if (!collectionTargets.has(name) || list.length !== 1 || !collection) reject("evidence");
          if (within && collection.source !== within) reject("evidence");
          queryTarget = true;
          facts += collection.available;
          collectionCall = true;
        } else {
          const items = list.map(resolve);
          if (within && items.some((item) => sourceOf(item.record) !== within)) reject("evidence");
          if (name === "OpenSource" && items[0]?.record.reference.presence !== "present")
            reject("evidence");
          if (name === "Metric" || name.endsWith("Chart")) {
            if (name !== "Metric" && items.length < 2) reject("numeric");
            try {
              numeric(items);
            } catch {
              reject("numeric");
            }
          }
          if (name !== "OpenSource" && name !== "Citation") facts += items.length;
          cited.push(...items);
          explicit.push(...(list as string[]));
        }
        args.push(JSON.stringify(key === "ids" ? list : list[0]));
      } else if (key === "media") {
        const list = schema.type === "array" ? v : [v];
        if (!Array.isArray(list) || list.length > (schema.maxItems ?? 1))
          reject("argument", `${name}.${key}`);
        unique(list as string[]);
        for (const id of list) {
          const found = asset(id, source);
          const record = records[found.index];
          if (record) cited.push(resolve(found.alias));
          if (found.ofRecord) recordImages.push(found.alias);
        }
        facts += list.length;
        args.push(JSON.stringify(v));
      } else if (key === "source") {
        args.push(String(source));
      } else if (key === "tone" || key === "measure" || key === "order") {
        if (typeof v !== "string" || !schema.enum?.includes(v))
          reject("argument", `${name}.${key}`);
        args.push(JSON.stringify(v));
      } else if (key === "limit" || key === "lanes") {
        if (
          typeof v !== "number" ||
          !Number.isInteger(v) ||
          v < (schema.minimum ?? 1) ||
          v > (schema.maximum ?? 10)
        )
          reject("argument", `${name}.${key}`);
        args.push(String(v));
      } else if (key === "collection") {
        // A whole captured collection for a locally computed statistic (P14F corrections).
        statCollection = scope.collections?.find((c) => c.alias === v);
        if (!statCollection?.host || (within && statCollection.source !== within))
          reject("evidence");
        facts += 1;
        args.push(JSON.stringify(v));
      } else if (key === "field") {
        // One numeric field of a sampled member names the column the statistic reads.
        if (typeof v !== "string" || !v.includes(".")) reject("argument", `${name}.${key}`);
        const item = resolve(v);
        const host = statCollection?.host;
        if (
          !host ||
          item.record.reference.blockId !== host ||
          item.record.reference.unit === "block" ||
          sourceOf(item.record) !== statCollection?.source
        )
          reject("evidence");
        try {
          numeric([item]);
        } catch {
          reject("numeric");
        }
        statField = item;
        cited.push(item);
        args.push(JSON.stringify(v));
      } else if (textProps.has(key)) {
        texts.push([key, schema]);
        args.push(""); // Filled after every citation in this subtree is known.
      } else reject("argument", `${name}.${key}`);
    }
    if (name === "Stat" || name === "Ranking") {
      if (!statCollection) reject("evidence");
      const measure = props.measure;
      if ((name === "Ranking" || measure !== "count") && !statField)
        reject("argument", `${name}.field`);
      // Totals and averages only where they mean something: never over ranks, ids or dates.
      if (
        (measure === "total" || measure === "average") &&
        statField &&
        (!["number", "currency", "quantity"].includes(statField.value?.type ?? "") ||
          /\b(?:rank|ranking|position|place|no|number|id|year|date)\b|#/i.test(statField.label))
      )
        reject("numeric");
    }
    // Text is checked against the evidence this component and its subtree cite. Statistic labels
    // describe locally computed page-wide values, so only other text is held to its sample.
    const sampled = name !== "Stat" && name !== "Ranking" && sampleOf(cited);
    for (const [key, schema] of texts) {
      const index = order.indexOf(key);
      args[index] = JSON.stringify(
        checkText(props[key], schema, cited, { sampled, where: `${name}.${key}` }),
      );
    }
    if (
      name === "Topic" &&
      parent === "Planner.topics" &&
      !namesEntity(String(props.title ?? ""), evidenceText(cited))
    )
      reject("text", "planner-entity@Topic.title");
    if (collectionCall && args.length !== 1) reject("evidence");
    // A record's own image (a product photo, a poster) may only illustrate that record: a
    // component that cites evidence must cite the record its image belongs to (P14F).
    if (
      "ids" in properties &&
      recordImages.some(
        (alias) => !explicit.some((id) => id === alias || id.startsWith(`${alias}.`)),
      )
    )
      reject("media");
    return { program: `${name}(${args.join(",")})`, cited };
  }
  /** Whether cited records are a strict subset of a larger captured collection. */
  function sampleOf(cited: readonly ReturnType<typeof resolveItem>[]) {
    return (scope.collections ?? []).some((c) => {
      if (!c.host) return false;
      const members = new Set(
        cited
          .filter(
            (item) =>
              item.record.reference.blockId === c.host &&
              item.record.reference.unit !== "block" &&
              sourceOf(item.record) === c.source,
          )
          .map((item) => item.record.reference.evidenceId),
      );
      return members.size > 0 && members.size < c.available;
    });
  }
  const out = emit(root, "", 0);
  if (!out) return final ? reject("structure", "root") : "";
  const program = `root = ${out.program}`;
  if (!facts || (query && !queryTarget))
    return final ? reject("structure", facts ? "query-target" : "no-evidence") : "";
  if (program.length > maxProgram) reject("limit");
  return program;
}
