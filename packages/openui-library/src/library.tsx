import { collectionAlias, evidenceAlias, libraryVersion, mediaAlias } from "@morph/contracts";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import type { ReactNode } from "react";
import { z } from "zod/v4";
import {
  CardsView,
  CoverageView,
  DisclosureView,
  ExplorerView,
  FactsView,
  FigureView,
  GalleryView,
  HeroView,
  InsightView,
  MediaTextView,
  PlannerView,
  ProcessView,
  RankingView,
  RelationsView,
  StatView,
} from "./experience.js";
import { Collection, Control, Panels, QueryBar, Single, SourceHeading } from "./surface.js";

/*
 * morph-v6 (P14H: Planner notes and named items), morph-v5 (P14G: Planner; morph-v4 in P14F corrections: Stat and Ranking; morph-v3 in P14D). Evidence leaves show captured text exactly. Experience components may carry
 * short synthesized text (titles, summaries, labels), each bound to cited evidence aliases. The
 * application validator checks every string: no markup, links or instructions, and every number
 * must appear in the cited evidence. Images are registered asset ids (m1..m12), never addresses.
 */
const ids = (min: number, max: number) => z.array(evidenceAlias).min(min).max(max);
const text = (min: number, max: number) => z.string().min(min).max(max);

const singles = ["Heading", "Paragraph", "Citation", "SourcePreview", "OpenSource", "Metric"].map(
  (name) =>
    defineComponent({
      name,
      description:
        name === "Metric"
          ? "One exact numeric field alias, never a literal."
          : name === "Heading"
            ? "A short captured heading alias. Prefer Hero or a Section label for titles."
            : "Display one captured evidence alias exactly, e.g. e1 or e2.0.",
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
          : name === "Article"
            ? "Captured passages in reading order, shown exactly. Use for detail, not as the whole page."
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

// Items: synthesized short text bound to the evidence it summarizes.
const Step = defineComponent({
  name: "Step",
  description:
    "One stage of a process: a short title (2-6 words) and a one or two sentence summary synthesized only from the cited ids, optional media id.",
  props: z.object({
    title: text(2, 48),
    summary: text(8, 280),
    ids: ids(1, 6),
    media: mediaAlias.optional(),
  }),
  component: () => null,
});
const Topic = defineComponent({
  name: "Topic",
  description:
    "One concept or item: a short title and a one or two sentence summary synthesized only from the cited ids, optional media id.",
  props: z.object({
    title: text(2, 48),
    summary: text(8, 280),
    ids: ids(1, 6),
    media: mediaAlias.optional(),
  }),
  component: () => null,
});
const Fact = defineComponent({
  name: "Fact",
  description:
    "A short attribute label (1-4 words) and one evidence alias whose captured text is the value.",
  props: z.object({ label: text(1, 40), id: evidenceAlias }),
  component: () => null,
});
const Relation = defineComponent({
  name: "Relation",
  description:
    "A relationship stated by the cited evidence: from, link (a short verb phrase) and to, each 1-4 words.",
  props: z.object({ from: text(1, 40), link: text(1, 32), to: text(1, 40), ids: ids(1, 4) }),
  component: () => null,
});
const toneSchema = z.enum(["note", "key", "caution"]);

// Inline blocks.
const Insight = defineComponent({
  name: "Insight",
  description:
    "One concise takeaway synthesized only from the cited ids. tone: note, key or caution.",
  props: z.object({ text: text(8, 240), ids: ids(1, 6), tone: toneSchema }),
  component: ({ props }) => <InsightView text={props.text} ids={props.ids} tone={props.tone} />,
});
const Facts = defineComponent({
  name: "Facts",
  description: "A compact attribute or specification table of Fact items.",
  props: z.object({ title: text(2, 48), facts: z.array(Fact.ref).min(1).max(12) }),
  component: ({ props }) => (
    <FactsView
      title={props.title}
      facts={props.facts.map((f) => ({ label: String(f.props.label), id: String(f.props.id) }))}
    />
  ),
});
const Figure = defineComponent({
  name: "Figure",
  description: "One registered source image with its captured caption and inspection.",
  props: z.object({ media: mediaAlias }),
  component: ({ props }) => <FigureView media={props.media} />,
});
const Coverage = defineComponent({
  name: "Coverage",
  description:
    "How the evidence covers each part of the objective, from the validated plan. No arguments.",
  props: z.object({}),
  component: () => <CoverageView />,
});
// Collection statistics (P14F corrections): the model chooses the statistic and its label; the
// renderer computes the value over every captured record of the collection.
const Stat = defineComponent({
  name: "Stat",
  description:
    "A collection-wide figure the user needs (e.g. lowest price), computed locally; not a bare item count. A label without numbers, a collection id, a measure and (except count) a numeric field alias of a sampled member, e.g. e1.6.",
  props: z.object({
    label: text(2, 40),
    collection: collectionAlias,
    measure: z.enum(["count", "min", "max", "total", "average"]),
    field: evidenceAlias.optional(),
  }),
  component: ({ props }) => (
    <StatView
      label={props.label}
      collection={props.collection}
      measure={props.measure}
      field={props.field}
    />
  ),
});
const Ranking = defineComponent({
  name: "Ranking",
  description:
    "Collection records ranked locally by a numeric field alias of a sampled member, highest or lowest, 3-10 shown.",
  props: z.object({
    title: text(2, 60),
    collection: collectionAlias,
    field: evidenceAlias,
    order: z.enum(["highest", "lowest"]),
    limit: z.number().int().min(3).max(10),
  }),
  component: ({ props }) => (
    <RankingView
      title={props.title}
      collection={props.collection}
      field={props.field}
      order={props.order}
      limit={props.limit}
    />
  ),
});
const inline = [...leaves, Insight, Facts, Figure, Coverage, Stat, Ranking];
const inlineRef = z.union(inline.map((c) => c.ref));

// Composite blocks.
type ItemNode = { props: Record<string, unknown> };
const topic = (node: ItemNode) => ({
  title: String(node.props.title),
  summary: String(node.props.summary),
  ids: node.props.ids as string[],
  media: typeof node.props.media === "string" ? node.props.media : undefined,
});
const Gallery = defineComponent({
  name: "Gallery",
  description: "Two to eight registered source images, browsable, with captions.",
  props: z.object({ media: z.array(mediaAlias).min(2).max(8) }),
  component: ({ props }) => <GalleryView media={props.media} />,
});
const Process = defineComponent({
  name: "Process",
  description:
    "An interactive process explorer: ordered Steps the user can step through. Only for stages the evidence orders.",
  props: z.object({ title: text(2, 60), steps: z.array(Step.ref).min(2).max(8) }),
  component: ({ props }) => <ProcessView title={props.title} steps={props.steps.map(topic)} />,
});
const Explorer = defineComponent({
  name: "Explorer",
  description:
    "A selectable concept navigator: Topics listed beside a detail panel showing the selected Topic, its evidence and media.",
  props: z.object({ title: text(2, 60), topics: z.array(Topic.ref).min(2).max(10) }),
  component: ({ props }) => <ExplorerView title={props.title} topics={props.topics.map(topic)} />,
});
const Cards = defineComponent({
  name: "Cards",
  description: "Comparable Topics as cards, with images when media ids are given.",
  props: z.object({ title: text(2, 60), topics: z.array(Topic.ref).min(2).max(12) }),
  component: ({ props }) => <CardsView title={props.title} topics={props.topics.map(topic)} />,
});
const Planner = defineComponent({
  name: "Planner",
  description:
    "A planning board for organizing a visit, a project or a choice: the user places each Topic into one of `lanes` numbered groups named by `lane` (e.g. lane Day, lanes 2 shows Day 1 and Day 2) or leaves it aside. Each placeable Topic is one named place, event, product or activity, titled as its passage names it; groups, categories and tips go in optional `notes`, never placed. Placement is the user's: never imply times, order, distances or feasibility. Use only when the objective asks to plan or organize.",
  props: z.object({
    title: text(2, 60),
    lane: z
      .string()
      .min(2)
      .max(16)
      .regex(/^\p{L}[\p{L} ]*$/u),
    lanes: z.number().int().min(2).max(5),
    topics: z.array(Topic.ref).min(2).max(12),
    notes: z.array(Topic.ref).min(1).max(6).optional(),
  }),
  component: ({ props }) => (
    <PlannerView
      title={props.title}
      lane={props.lane}
      lanes={props.lanes}
      topics={props.topics.map(topic)}
      notes={props.notes?.map(topic) ?? []}
    />
  ),
});
const Relations = defineComponent({
  name: "Relations",
  description: "A small relationship diagram of Relation items stated by the evidence.",
  props: z.object({ title: text(2, 60), relations: z.array(Relation.ref).min(1).max(8) }),
  component: ({ props }) => (
    <RelationsView
      title={props.title}
      relations={props.relations.map((r) => ({
        from: String(r.props.from),
        link: String(r.props.link),
        to: String(r.props.to),
        ids: r.props.ids as string[],
      }))}
    />
  ),
});
const Hero = defineComponent({
  name: "Hero",
  description:
    "Editorial introduction: a concise title (2-8 words, never a sentence), a summary of one to three sentences synthesized only from the cited ids, and an optional lead media id.",
  props: z.object({
    title: text(2, 72),
    summary: text(16, 360),
    ids: ids(1, 6),
    media: mediaAlias.optional(),
  }),
  component: ({ props }) => (
    <HeroView title={props.title} summary={props.summary} ids={props.ids} media={props.media} />
  ),
});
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
  description: "Responsive columns of short inline content.",
  props: z.object({ children: z.array(inlineRef).min(1).max(12) }),
  component: ({ props, renderNode }) => (
    <div className="mu-grid">{compose(props.children, renderNode)}</div>
  ),
});
const MediaText = defineComponent({
  name: "MediaText",
  description: "A registered source image beside related inline content.",
  props: z.object({ media: mediaAlias, children: z.array(inlineRef).min(1).max(8) }),
  component: ({ props, renderNode }) => (
    <MediaTextView media={props.media}>{compose(props.children, renderNode)}</MediaTextView>
  ),
});
const block = z.union(
  [...inline, Grid, MediaText, Gallery, Process, Explorer, Cards, Planner, Relations].map(
    (c) => c.ref,
  ),
);
const Section = defineComponent({
  name: "Section",
  description:
    "Group related content under a short specific label (1-5 words, e.g. 'Where it happens'), never a generic word.",
  props: z.object({ label: text(2, 48), children: z.array(block).min(1).max(24) }),
  component: ({ props, renderNode }) => (
    <section>
      <h3>{props.label}</h3>
      {compose(props.children, renderNode)}
    </section>
  ),
});
const Disclosure = defineComponent({
  name: "Disclosure",
  description: "Expandable secondary detail under a short specific title, collapsed at first.",
  props: z.object({ title: text(2, 60), children: z.array(block).min(1).max(16) }),
  component: ({ props, renderNode }) => (
    <DisclosureView title={props.title}>{compose(props.children, renderNode)}</DisclosureView>
  ),
});
// The application titles the section from trusted source metadata. Every alias inside it
// must come from that source.
const SourceSection = defineComponent({
  name: "SourceSection",
  description: "Findings from one numbered source only. The application supplies its title.",
  props: z.object({
    source: z.number().int().min(1).max(4),
    children: z.array(block).min(1).max(24),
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
  description: "Root, a vertical sequence of content. Start with Hero when introducing a subject.",
  props: z.object({
    children: z
      .array(z.union([block, Hero.ref, Section.ref, Disclosure.ref, SourceSection.ref, Tabs.ref]))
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
  components: [
    Stack,
    Hero,
    Section,
    Disclosure,
    SourceSection,
    Tabs,
    Grid,
    MediaText,
    Gallery,
    Process,
    Explorer,
    Cards,
    Planner,
    Relations,
    Insight,
    Facts,
    Figure,
    Coverage,
    Stat,
    Ranking,
    Step,
    Topic,
    Fact,
    Relation,
    ...leaves,
  ],
});
