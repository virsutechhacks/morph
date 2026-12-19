import { numeric, resolveItem } from "@morph/action-engine";
import {
  type Evidence,
  type GatewayAttempt,
  maxProgram,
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
  constructor(readonly issue: NonNullable<GatewayAttempt["parserError"]>) {
    super("Invalid OpenUI program");
  }
}
function reject(issue: ProgramError["issue"]): never {
  throw new ProgramError(issue);
}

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
  if (statements.length > 64) reject("limit");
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
      if (++visited > 128) reject("limit");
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
  collections?: readonly { alias: string; source: number; available: number }[];
}
const collectionTargets = new Set(["RecordList", "CardCollection", "DataTable", "Selection"]);
export function validateProgram(
  raw: string,
  records: readonly Evidence[],
  final = true,
  scope: Scope = {},
) {
  const sources = scope.sources ?? [];
  const sourceOf = (record: Evidence) =>
    sources.findIndex((key) => sameSnapshot(key, record.reference)) + 1;
  const body = content(raw, final);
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
    reject("lang-core");
  }
  if (!root) return final ? reject("structure") : "";
  let facts = 0,
    query = false,
    queryTarget = false;
  // Use the SDK's resolved, schema-mapped props. Emit only inert, verified
  // component calls. No provider text, wrappers or expressions reach Renderer.
  // `within` is the 1-based source a SourceSection restricts its subtree to, or 0.
  function emit(value: unknown, parent: string, level: number, within = 0): string {
    if (level > 6) reject("limit");
    if (!isElementNode(value) || value.hasDynamicProps || value.partial) reject("expression");
    const { typeName: name, props } = value;
    if (!Object.hasOwn(defs, name) || (parent === "") !== (name === generated.root))
      reject("component");
    if (parent === "Tabs" && name !== "Section" && name !== "SourceSection") reject("structure");
    const properties = defs[name as keyof typeof defs].properties;
    if (
      Object.keys(props).length !== Object.keys(properties).length ||
      Object.keys(props).some((key) => !Object.hasOwn(properties, key))
    )
      reject("argument");
    if ("children" in properties) {
      if (
        parent === "Grid" ||
        ((parent === "Section" || parent === "SourceSection") && name !== "Grid")
      )
        reject("structure");
      const children = props.children;
      if (!Array.isArray(children) || children.length > properties.children.maxItems)
        reject("argument");
      if (
        name === "Section" &&
        (typeof props.label !== "string" ||
          !defs.Section.properties.label.enum.includes(props.label))
      )
        reject("section-label");
      let source = within;
      if (name === "SourceSection") {
        source = props.source as number;
        if (!Number.isInteger(source) || source < 1 || source > sources.length) reject("structure");
      }
      const rendered = children
        .map((child) => emit(child, name, level + 1, source))
        .filter(Boolean);
      if (!rendered.length) return final ? reject("structure") : "";
      if (name === "Tabs")
        unique(
          children.map((child) => String(child.props.label ?? `source ${child.props.source}`)),
        );
      const label =
        name === "Section"
          ? `${JSON.stringify(props.label)},`
          : name === "SourceSection"
            ? `${source},`
            : "";
      return `${name}(${label}[${rendered.join(",")}])`;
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
    if (!("id" in properties || "ids" in properties)) return `${name}()`;
    const ids = "ids" in properties ? props.ids : [props.id];
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ("ids" in properties && ids.length > properties.ids.maxItems) ||
      !ids.every((id) => typeof id === "string")
    )
      reject("argument");
    unique(ids);
    if (ids.some((id) => /^c/.test(id))) {
      // One collection replaces an explicit list. Its records stay local to the renderer.
      const collection = scope.collections?.find((c) => c.alias === ids[0]);
      if (!collectionTargets.has(name) || ids.length !== 1 || !collection) reject("evidence");
      if (within && collection.source !== within) reject("evidence");
      queryTarget = true;
      facts += collection.available;
      return `${name}(${JSON.stringify(ids)})`;
    }
    const items = ids.map((id) => {
      try {
        return resolveItem(records, id);
      } catch {
        return reject("evidence");
      }
    });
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
    return `${name}(${JSON.stringify("ids" in properties ? ids : ids[0])})`;
  }
  const program = `root = ${emit(root, "", 0)}`;
  if (!facts || (query && !queryTarget)) return final ? reject("structure") : "";
  if (program.length > maxProgram) reject("limit");
  return program;
}
