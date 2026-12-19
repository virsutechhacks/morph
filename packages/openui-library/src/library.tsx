import { collectionAlias, evidenceAlias, libraryVersion } from "@morph/contracts";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import type { ReactNode } from "react";
import { z } from "zod/v4";
import { Collection, Control, Panels, QueryBar, Single, SourceHeading } from "./surface.js";

const singles = ["Heading", "Paragraph", "Citation", "SourcePreview", "OpenSource", "Metric"].map(
  (name) =>
    defineComponent({
      name,
      description:
        name === "Metric"
          ? "One exact numeric field alias, never a literal."
          : "Display one captured evidence alias, e.g. e1 or e2.0. Never supply text or URLs.",
      props: z.object({ id: evidenceAlias }),
      component: ({ props }) => <Single name={name} id={props.id} />,
    }),
);
// List-like components may instead name one captured collection, e.g. ["c1"]. The renderer
// shows its locally held records. The model never sees or reproduces those records.
export const collectionTargets = ["RecordList", "CardCollection", "DataTable", "Selection"];
const collections = [
  "Article",
  "Accordion",
  "RecordList",
  "CardCollection",
  "DataTable",
  "ComparisonTable",
  "BarChart",
  "LineChart",
  "Timeline",
  "Selection",
].map((name) =>
  defineComponent({
    name,
    description: name.endsWith("Chart")
      ? "Two or more comparable exact numeric field aliases with identical units."
      : collectionTargets.includes(name)
        ? 'Distinct evidence aliases, or exactly one collection id such as ["c1"] to show all of its captured records.'
        : name === "ComparisonTable"
          ? "Field or record aliases from one or more sources. Rows align by label. Absent values are shown as missing."
          : "An ordered array of distinct evidence aliases. Use whole record IDs for lists and tables.",
    props: z.object({
      ids: z
        .array(
          collectionTargets.includes(name)
            ? z.union([evidenceAlias, collectionAlias])
            : evidenceAlias,
        )
        .min(1)
        .max(24),
    }),
    component: ({ props }) => <Collection name={name} ids={props.ids} />,
  }),
);
const controls = ["Search", "RecordFilter", "RecordSort", "LoadMore"].map((name) =>
  defineComponent({
    name,
    description:
      name === "LoadMore"
        ? "Request bounded scrolling on the source page."
        : "Local control for lists, tables, selection and cards. No arguments.",
    props: z.object({}),
    component: () => <Control name={name} />,
  }),
);
const leaves = [...singles, ...collections, ...controls];
const leaf = z.union(leaves.map((c) => c.ref));
// Group only adjacent local controls. Keep generated order and panel/source boundaries.
function compose<T extends { typeName: string }>(children: T[], render: (child: T) => ReactNode) {
  const nodes: ReactNode[] = [];
  const local = (child: T) => ["Search", "RecordFilter", "RecordSort"].includes(child.typeName);
  for (let i = 0; i < children.length; ) {
    const start = i;
    while (i < children.length && local(children[i] as T)) i++;
    if (i > start)
      nodes.push(
        <QueryBar key={start}>{children.slice(start, i).map((child) => render(child))}</QueryBar>,
      );
    else nodes.push(render(children[i++] as T));
  }
  return nodes;
}
const Grid = defineComponent({
  name: "Grid",
  description: "Responsive columns of content.",
  props: z.object({ children: z.array(leaf).min(1).max(12) }),
  component: ({ props, renderNode }) => (
    <div className="mu-grid">{compose(props.children, renderNode)}</div>
  ),
});
const Section = defineComponent({
  name: "Section",
  description: "Group related content with a short interface label.",
  props: z.object({
    label: z.enum([
      "Overview",
      "Details",
      "Highlights",
      "Records",
      "Sources",
      "Explore",
      "Comparison",
      "Timeline",
      "Reading",
      "Selection",
      "More",
      "Context",
      "Summary",
      "History",
      "Resources",
      "Related",
      "Contents",
      "Links",
      "Shared",
      "Differences",
      "Complementary",
      "Possible conflicts",
      "Gaps",
      "Findings",
    ]),
    children: z
      .array(z.union([leaf, Grid.ref]))
      .min(1)
      .max(24),
  }),
  component: ({ props, renderNode }) => (
    <section>
      <h3>{props.label}</h3>
      {compose(props.children, renderNode)}
    </section>
  ),
});
// The application titles the section from trusted source metadata. Every alias inside it
// must come from that source.
const SourceSection = defineComponent({
  name: "SourceSection",
  description: "Findings from one numbered source only. The application supplies its title.",
  props: z.object({
    source: z.number().int().min(1).max(4),
    children: z
      .array(z.union([leaf, Grid.ref]))
      .min(1)
      .max(24),
  }),
  component: ({ props, renderNode }) => (
    <section>
      <SourceHeading source={props.source} />
      {compose(props.children, renderNode)}
    </section>
  ),
});
const Tabs = defineComponent({
  name: "Tabs",
  description: "Distinctly labelled Sections or distinct SourceSections as switchable panels.",
  props: z.object({
    children: z
      .array(z.union([Section.ref, SourceSection.ref]))
      .min(1)
      .max(8),
  }),
  component: ({ props, renderNode }) => (
    <Panels
      panels={props.children.map((child) => ({
        label: "label" in child.props ? String(child.props.label) : Number(child.props.source),
        body: renderNode(child),
      }))}
    />
  ),
});
const Stack = defineComponent({
  name: "Stack",
  description: "Root, a vertical sequence of content.",
  props: z.object({
    children: z
      .array(z.union([leaf, Grid.ref, Section.ref, SourceSection.ref, Tabs.ref]))
      .min(1)
      .max(32),
  }),
  component: ({ props, renderNode }) => (
    <div className="mu-stack">{compose(props.children, renderNode)}</div>
  ),
});
export const library = createLibrary({
  id: libraryVersion,
  root: "Stack",
  components: [Stack, Grid, Section, SourceSection, Tabs, ...leaves],
});
