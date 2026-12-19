import { numeric, resolveItem } from "@morph/action-engine";
import { type Evidence, type GatewayAttempt, maxProgram } from "@morph/contracts";
import {
  type ASTNode,
  createParser,
  type LibrarySpec,
  parseExpression,
  split,
  tokenize,
} from "@openuidev/lang-core";
import generated from "./library.spec.json" with { type: "json" };
export const specification = generated as LibrarySpec;
const parser = createParser(generated.schema, generated.root);
const defs = generated.schema.$defs;
export class ProgramError extends Error {
  constructor(readonly issue: NonNullable<GatewayAttempt["parserError"]>) {
    super("Invalid OpenUI program");
  }
}
const reject = (issue: ProgramError["issue"]): never => {
  throw new ProgramError(issue);
};
function literal(node: ASTNode | undefined) {
  return node?.k === "Str" ? node.v : reject("argument");
}
function array(node: ASTNode | undefined, limit: number) {
  return node?.k === "Arr" && node.els.length > 0 && node.els.length <= limit
    ? node.els
    : reject("argument");
}
function unique(ids: string[]) {
  if (new Set(ids).size !== ids.length) reject("duplicate");
}
function compact(value: string) {
  return value.replace(/"[^"]*"|\s+/g, (part) => (part.startsWith('"') ? part : ""));
}
// OpenUI accepts expressions and recovers malformed input. Require a lossless round trip
// through its AST before the renderer sees even a provisional subtree.
function serialize(node: ASTNode): string {
  switch (node.k) {
    case "Comp":
      return `${node.name}(${node.args.map(serialize).join(",")})`;
    case "Ref":
      return node.n;
    case "Arr":
      return `[${node.els.map(serialize).join(",")}]`;
    case "Str":
      return JSON.stringify(node.v);
    default:
      return reject("expression");
  }
}
export function validateProgram(raw: string, records: Evidence[], final = true) {
  if (raw.length > maxProgram) reject("limit");
  let text = raw.trim().replace(/^\x60\x60\x60(?:openui(?:-lang)?)?\s*\n/i, "");
  if (text !== raw.trim()) {
    if (final && !text.endsWith("```")) reject("fence");
    text = text.replace(/\n\s*\x60\x60\x60$/, "").trim();
  }
  if (!text) return final ? reject("empty") : "";
  if (text.startsWith("]]>openui:")) reject("message-envelope");
  if (text.includes("```")) reject("fence");
  if (!/^[\w"=(),.[\]\s]+$/.test(text)) reject("character");
  let depth = 0;
  for (const c of text) {
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    if (depth < 0) reject("delimiter");
    if (depth > 14) reject("limit");
  }
  if (depth) return final ? reject("delimiter") : "";
  const statements = split(tokenize(text));
  if (statements.length > 64) reject("limit");
  if (statements[0]?.id !== "root") reject("structure");
  const nodes = new Map<string, ASTNode>();
  const lines = statements.map(({ id, tokens }) => {
    if (!/^[a-z][a-zA-Z0-9_]{0,39}$/.test(id) || nodes.has(id) || id in Object.prototype)
      reject("identifier");
    const node = parseExpression(tokens);
    if (node.k !== "Comp" || !Object.hasOwn(defs, node.name)) reject("component");
    nodes.set(id, node);
    return `${id}=${serialize(node)}`;
  });
  if (compact(text) !== lines.join("")) reject("round-trip");
  const used = new Set<string>();
  let count = 0;
  let facts = 0;
  let query = false;
  let queryTarget = false;
  function expand(node: ASTNode, parent: string, level: number): string {
    if (level > 6 || ++count > 128) return reject("limit");
    if (node.k === "Ref") {
      const target = nodes.get(node.n);
      if (!target) return final ? reject("reference") : "";
      if (used.has(node.n)) return reject("reference");
      used.add(node.n);
      return expand(target, parent, level);
    }
    if (node.k !== "Comp" || !Object.hasOwn(defs, node.name)) return reject("component");
    const { name, args } = node;
    const properties = defs[name as keyof typeof defs].properties;
    if (args.length !== Object.keys(properties).length || (parent === "") !== (name === "Stack"))
      reject("component");
    if (parent === "Tabs" && name !== "Section") reject("structure");
    if ("children" in properties) {
      if (parent === "Grid" || (parent === "Section" && name !== "Grid")) reject("structure");
      if (name === "Section" && !defs.Section.properties.label.enum.includes(literal(args[0])))
        reject("section-label");
      const children = array(args.at(-1), properties.children.maxItems)
        .map((n) => expand(n, name, level + 1))
        .filter(Boolean);
      if (!children.length) return final ? reject("structure") : "";
      if (name === "Tabs") unique(children.map((c) => c.split(",")[0] ?? ""));
      return (
        name +
        "(" +
        (name === "Section" ? `${JSON.stringify(literal(args[0]))},` : "") +
        "[" +
        children.join(",") +
        "])"
      );
    }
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
    if (args.length) {
      const ids =
        "ids" in properties
          ? array(args[0], properties.ids.maxItems).map(literal)
          : [literal(args[0])];
      unique(ids);
      const items = ids.map((id) => {
        try {
          return resolveItem(records, id);
        } catch {
          return reject("evidence");
        }
      });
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
    }
    return serialize(node);
  }
  const program = `root = ${expand({ k: "Ref", n: "root" }, "", 0)}`;
  if (final && used.size !== nodes.size) reject("reference");
  if (!facts || (query && !queryTarget)) return final ? reject("structure") : "";
  if (program.length > maxProgram) reject("limit");
  const { root, meta } = parser.parse(program);
  if (
    !root ||
    meta.errors.length ||
    meta.unresolved.length ||
    meta.incomplete ||
    meta.orphaned.length
  )
    reject("lang-core");
  return program;
}
