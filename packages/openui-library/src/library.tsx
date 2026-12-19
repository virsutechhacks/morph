import { evidenceAlias, libraryVersion } from "@morph/contracts";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { Collection, Control, Panels, Single } from "./surface.js";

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
      : "An ordered array of distinct evidence aliases. Use whole record IDs for lists and tables.",
    props: z.object({ ids: z.array(evidenceAlias).min(1).max(24) }),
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
const Grid = defineComponent({
  name: "Grid",
  description: "Responsive columns of content.",
  props: z.object({ children: z.array(leaf).min(1).max(12) }),
  component: ({ props, renderNode }) => <div className="mu-grid">{renderNode(props.children)}</div>,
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
    ]),
    children: z
      .array(z.union([leaf, Grid.ref]))
      .min(1)
      .max(24),
  }),
  component: ({ props, renderNode }) => (
    <section>
      <h3>{props.label}</h3>
      {renderNode(props.children)}
    </section>
  ),
});
const Tabs = defineComponent({
  name: "Tabs",
  description: "Distinctly labelled Sections as switchable panels.",
  props: z.object({ children: z.array(Section.ref).min(1).max(8) }),
  component: ({ props, renderNode }) => (
    <Panels
      panels={props.children.map((child) => ({
        label: String(child.props.label),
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
      .array(z.union([leaf, Grid.ref, Section.ref, Tabs.ref]))
      .min(1)
      .max(32),
  }),
  component: ({ props, renderNode }) => (
    <div className="mu-stack">{renderNode(props.children)}</div>
  ),
});
export const library = createLibrary({
  id: libraryVersion,
  root: "Stack",
  components: [Stack, Grid, Section, Tabs, ...leaves],
});
