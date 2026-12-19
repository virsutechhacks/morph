"use client";

import type {
  CaptureOutcome,
  GraphBlock,
  LoadMoreOutcome,
  MorphErrorPayload,
  MutationBatchSummary,
  ObservationState,
  PageGraph,
  TabSnapshot,
} from "@morph/contracts";
import { Button, cn, IconButton } from "@morph/design-system";
import { X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { getBridge } from "../../lib/bridge";
import { useShell } from "../../lib/store";
import { ContextInspector } from "./context-inspector";

type CaptureState =
  | { status: "idle" }
  | { status: "capturing"; tabId: string }
  | { status: "done"; outcome: CaptureOutcome }
  | { status: "error"; error: MorphErrorPayload };

const KINDS = ["all", "heading", "paragraph", "list", "table", "dataset", "code", "image", "quote"];

/**
 * Development-only Semantic Page Graph inspector (AD-42, Phase 6). It captures the active tab on
 * request, observes dynamic DOM mutations when explicitly enabled, performs user-initiated bounded
 * infinite-scroll loading, and displays revisions, logical identities, evidence versions,
 * reconciliation counts, mutation processing and completeness. Graph content is untrusted website
 * data and is only ever rendered as text.
 */
export function GraphInspector({ tab }: { tab: TabSnapshot | null }) {
  const close = useShell((s) => s.toggleInspector);
  const [state, setState] = useState<CaptureState>({ status: "idle" });
  const [observation, setObservation] = useState<ObservationState | null>(null);
  const [lastMutation, setLastMutation] = useState<MutationBatchSummary | null>(null);
  const [loadingMore, setLoadingMore] = useState<{ active: boolean; tabId: string | null }>({
    active: false,
    tabId: null,
  });
  const [loadMoreOutcome, setLoadMoreOutcome] = useState<LoadMoreOutcome | null>(null);
  const [kind, setKind] = useState("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const activeTabId = tab?.id ?? null;
  const activeInstanceId = tab?.pageInstanceId ?? null;

  // Subscribe to main-process push events for mutation updates, observer state and load-more.
  useEffect(() => {
    const bridge = getBridge();
    if (!bridge || !activeTabId || activeInstanceId === null) return;
    return bridge.capture.onUpdated((event) => {
      if (event.kind === "observation-changed") {
        if (event.state.tabId === activeTabId) setObservation(event.state);
        return;
      }
      if (event.kind === "mutation-captured") {
        if (event.tabId !== activeTabId || event.pageInstanceId !== activeInstanceId) return;
        setLastMutation(event.mutation);
        setState({ status: "done", outcome: event.outcome });
        return;
      }
      if (event.kind === "load-more-finished") {
        if (event.outcome.tabId !== activeTabId) return;
        setLoadMoreOutcome(event.outcome);
        setLoadingMore({ active: false, tabId: null });
        if (event.outcome.graph) {
          setState({
            status: "done",
            outcome: {
              status: "captured",
              graph: event.outcome.graph,
              changes: event.outcome.changes,
            },
          });
        }
      }
    });
  }, [activeTabId, activeInstanceId]);

  const capture = async () => {
    const bridge = getBridge();
    if (!bridge || !tab) return;
    setState({ status: "capturing", tabId: tab.id });
    setSelected(null);
    const result = await bridge.capture.page({ tabId: tab.id, pageInstanceId: tab.pageInstanceId });
    setState(
      result.ok
        ? { status: "done", outcome: result.value }
        : { status: "error", error: result.error },
    );
  };

  const toggleObserve = async () => {
    const bridge = getBridge();
    if (!bridge || !tab) return;
    const currentlyObserving =
      observation?.active === true &&
      observation.tabId === tab.id &&
      observation.pageInstanceId === tab.pageInstanceId;
    const result = await bridge.capture.observe({
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
      enabled: !currentlyObserving,
    });
    if (result.ok) {
      setObservation(result.value);
    } else {
      setState({ status: "error", error: result.error });
    }
  };

  const loadMore = async () => {
    const bridge = getBridge();
    if (!bridge || !tab) return;
    setLoadingMore({ active: true, tabId: tab.id });
    setLoadMoreOutcome(null);
    const result = await bridge.capture.loadMore({
      tabId: tab.id,
      pageInstanceId: tab.pageInstanceId,
    });
    setLoadingMore({ active: false, tabId: null });
    if (result.ok) {
      setLoadMoreOutcome(result.value);
      if (result.value.graph) {
        setState({
          status: "done",
          outcome: {
            status: "captured",
            graph: result.value.graph,
            changes: result.value.changes,
          },
        });
      }
    } else {
      setState({ status: "error", error: result.error });
    }
  };

  const graph =
    state.status === "done" && state.outcome.status === "captured" ? state.outcome.graph : null;
  const stale =
    graph !== null &&
    tab !== null &&
    (graph.source.tabId !== tab.id || graph.source.pageInstanceId !== tab.pageInstanceId);
  const observingThisPage =
    observation?.active === true &&
    tab !== null &&
    observation.tabId === tab.id &&
    observation.pageInstanceId === tab.pageInstanceId;
  const busy = state.status === "capturing" || loadingMore.active;

  const cancel = () => {
    const targetTabId =
      state.status === "capturing" ? state.tabId : loadingMore.active ? loadingMore.tabId : null;
    if (targetTabId) void getBridge()?.capture.cancel({ tabId: targetTabId });
  };

  return (
    <aside
      aria-label="Page graph inspector"
      data-testid="graph-inspector"
      className="mr-2 mb-2 flex w-[380px] shrink-0 flex-col overflow-hidden rounded-canvas border border-border bg-elevated text-meta text-text-primary"
    >
      <header className="flex items-center gap-2 border-border border-b px-3 py-2">
        <h2 className="flex-1 text-ui-strong">Page graph</h2>
        <span className="rounded-control bg-hover px-1.5 text-text-secondary-chrome">dev</span>
        <IconButton icon={X} label="Close inspector" onClick={close} />
      </header>
      <div className="flex flex-wrap items-center gap-1.5 border-border border-b px-3 py-2">
        <Button
          data-testid="graph-capture"
          size="sm"
          disabled={tab?.lifecycle !== "ready" || busy}
          onClick={() => void capture()}
        >
          {state.status === "capturing" ? "Capturing…" : "Capture page"}
        </Button>
        <Button
          data-testid="graph-observe"
          size="sm"
          variant={observingThisPage ? "secondary" : "ghost"}
          disabled={tab?.lifecycle !== "ready" || loadingMore.active}
          onClick={() => void toggleObserve()}
        >
          {observingThisPage ? "Stop watching" : "Watch changes"}
        </Button>
        <Button
          data-testid="graph-load-more"
          size="sm"
          variant="ghost"
          disabled={tab?.lifecycle !== "ready" || busy}
          onClick={() => void loadMore()}
        >
          {loadingMore.active ? "Loading…" : "Load more"}
        </Button>
        {busy ? (
          <Button data-testid="graph-cancel" size="sm" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        ) : null}
        <span data-testid="graph-status" className="w-full truncate text-text-secondary-chrome">
          {statusLine(state, tab, stale, loadingMore.active, observingThisPage)}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ContextInspector key={activeTabId} activeId={activeTabId} />
        {state.status === "done" && state.outcome.status === "ineligible" ? (
          <Section title="Not captured">
            <ul data-testid="graph-reasons" className="list-disc pl-4">
              {state.outcome.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </Section>
        ) : null}
        {state.status === "error" ? (
          <Section title="Capture failed">
            <p data-testid="graph-error">
              {state.error.code}: {state.error.message}
            </p>
          </Section>
        ) : null}
        {observation && tab && observation.tabId === tab.id ? (
          <ObservationSection observation={observation} lastMutation={lastMutation} />
        ) : null}
        {loadMoreOutcome && tab && loadMoreOutcome.tabId === tab.id ? (
          <LoadMoreSection outcome={loadMoreOutcome} />
        ) : null}
        {graph ? (
          <GraphView
            graph={graph}
            changes={
              state.status === "done" && state.outcome.status === "captured"
                ? state.outcome.changes
                : null
            }
            kind={kind}
            query={query}
            selected={selected}
            onKind={setKind}
            onQuery={setQuery}
            onSelect={setSelected}
          />
        ) : null}
      </div>
    </aside>
  );
}

function statusLine(
  state: CaptureState,
  tab: TabSnapshot | null,
  stale: boolean,
  loadingMore: boolean,
  observing: boolean,
): string {
  if (!tab) return "No tab";
  if (loadingMore) return "Loading additional content…";
  if (state.status === "capturing") return "Reading the page…";
  if (state.status === "error") return "Failed";
  if (state.status === "done" && state.outcome.status === "ineligible") return "Ineligible";
  if (state.status === "done" && state.outcome.status === "captured") {
    const { graph } = state.outcome;
    if (stale) return "Stale: the active tab shows another page";
    const watchTag = observing ? " · watching" : "";
    return `${graph.pageType} (inferred) · ${graph.coverage.status} · rev ${graph.source.captureRevision} · ${Math.round(graph.timings.totalMs)} ms${watchTag}`;
  }
  return tab.lifecycle === "ready"
    ? observing
      ? "Watching"
      : "Ready"
    : `Page is ${tab.lifecycle}`;
}

function ObservationSection({
  observation,
  lastMutation,
}: {
  observation: ObservationState;
  lastMutation: MutationBatchSummary | null;
}) {
  return (
    <Section
      title={`Observation: ${observation.active ? "active" : (observation.stopReason ?? "stopped")}`}
    >
      <Facts
        testId="graph-observation"
        facts={[
          [
            "State",
            observation.active ? "watching" : `stopped (${observation.stopReason ?? "idle"})`,
          ],
          ["Batches", observation.batchesProcessed],
          [
            "Targeted / fallback",
            `${observation.targetedCaptures} / ${observation.fullFallbackCaptures}`,
          ],
          ["Ignored mutations", observation.ignoredMutations],
          ["Open shadow roots", observation.observedShadowRoots],
          ...(lastMutation
            ? ([
                [
                  "Last batch",
                  `#${lastMutation.seq} · ${lastMutation.captureMode} · ${lastMutation.meaningfulMutations}/${lastMutation.rawMutations} meaningful (${Math.round(lastMutation.coalescedMs)} ms)`,
                ],
                [
                  "Categories",
                  `+${lastMutation.categories.added} −${lastMutation.categories.removed} text:${lastMutation.categories.text} attr:${lastMutation.categories.attributes} shadow:${lastMutation.categories.shadow} lazy:${lastMutation.categories.lazy}`,
                ],
              ] as [string, string | number][])
            : []),
        ]}
      />
    </Section>
  );
}

function LoadMoreSection({ outcome }: { outcome: LoadMoreOutcome }) {
  return (
    <Section title={`Incremental load: ${outcome.status}`}>
      <Facts
        testId="graph-load-more-result"
        facts={[
          ["Outcome", `${outcome.status} (${outcome.stopReason})`],
          ["Scroll target", outcome.scrollTarget],
          ["Scroll attempts", outcome.scrollAttempts],
          ["Initial records", outcome.initialRecords],
          ["New unique records", outcome.newRecords],
          ["Updated records", outcome.updatedRecords],
          ["Duplicates avoided", outcome.duplicatesAvoided],
          ["Previously observed", outcome.previouslyObservedRecords],
          ["Total records", outcome.totalRecords],
          ["Duration", `${Math.round(outcome.durationMs)} ms`],
          [
            "End of content",
            outcome.endOfContentDetected
              ? `yes (${outcome.endOfContentSignal ?? "detected"})`
              : "not detected",
          ],
          ...(outcome.cancellationNote
            ? ([["Cancellation", outcome.cancellationNote]] as [string, string][])
            : []),
          ...(outcome.ineligibleReasons.length > 0
            ? ([["Ineligible", outcome.ineligibleReasons.join(", ")]] as [string, string][])
            : []),
        ]}
      />
    </Section>
  );
}

function GraphView({
  graph,
  changes,
  kind,
  query,
  selected,
  onKind,
  onQuery,
  onSelect,
}: {
  graph: PageGraph;
  changes: Extract<CaptureOutcome, { status: "captured" }>["changes"];
  kind: string;
  query: string;
  selected: string | null;
  onKind: (kind: string) => void;
  onQuery: (query: string) => void;
  onSelect: (id: string | null) => void;
}) {
  const blocks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return graph.blocks.filter(
      (block) =>
        (kind === "all" || block.kind === kind) &&
        (!needle ||
          block.address.toLowerCase().includes(needle) ||
          block.logicalId.toLowerCase().includes(needle) ||
          preview(block).toLowerCase().includes(needle)),
    );
  }, [graph, kind, query]);
  const block = graph.blocks.find((b) => b.id === selected) ?? null;
  const { counts, excluded, unsupported } = graph.coverage;

  return (
    <>
      <Section title="Source">
        <Facts
          testId="graph-source"
          facts={[
            ["Capture", graph.captureId],
            ["Tab", graph.source.tabId],
            ["Page instance", graph.source.pageInstanceId],
            ["Navigation epoch", graph.source.navigationEpoch],
            ["Revision", graph.source.captureRevision],
            ["Captured", graph.source.capturedAt],
            ["Title", graph.source.title],
            ["Trust", graph.trust],
          ]}
        />
      </Section>
      <Section title="Timings (ms)">
        <Facts
          testId="graph-timings"
          facts={[
            ["Extract", graph.timings.extractMs.toFixed(1)],
            ["Script round trip", graph.timings.scriptMs.toFixed(1)],
            ["Build", graph.timings.buildMs.toFixed(1)],
            ["Total", `${graph.timings.totalMs.toFixed(1)} of ${graph.timings.budgetMs}`],
          ]}
        />
      </Section>
      <Section title={`Coverage: ${graph.coverage.status}`}>
        {graph.coverage.reasons.length > 0 ? (
          <p className="mb-1 text-text-secondary-chrome">
            Limits reached: {graph.coverage.reasons.join(", ")}
          </p>
        ) : null}
        <Facts testId="graph-counts" facts={Object.entries(counts).filter(([, n]) => n > 0)} />
        <h4 className="mt-2 text-text-secondary-chrome">Excluded</h4>
        {Object.values(excluded).some((n) => n > 0) ? (
          <Facts
            testId="graph-excluded"
            facts={Object.entries(excluded).filter(([, n]) => n > 0)}
          />
        ) : (
          <p className="text-text-secondary-chrome">Nothing</p>
        )}
        {Object.values(unsupported).some((n) => n > 0) ? (
          <>
            <h4 className="mt-2 text-text-secondary-chrome">Unsupported</h4>
            <Facts facts={Object.entries(unsupported).filter(([, n]) => n > 0)} />
          </>
        ) : null}
        {graph.coverage.instructionLike > 0 ? (
          <p className="mt-1">Instruction-like blocks: {graph.coverage.instructionLike}</p>
        ) : null}
        {changes ? (
          <p data-testid="graph-changes" className="mt-1 text-text-secondary-chrome">
            Since revision {changes.previousRevision} ({changes.captureMode}): +{changes.added} −
            {changes.removed} ~{changes.changed} ↔{changes.moved} ={changes.unchanged}
            {changes.previouslyObserved > 0 ? ` ◌${changes.previouslyObserved} prev-obs` : ""}
            {changes.reappeared > 0 ? ` ↻${changes.reappeared} reappeared` : ""}
            {changes.newDatasets > 0 ? ` +${changes.newDatasets} ds` : ""}
            {changes.recycledNodesDetected > 0 ? ` recycled:${changes.recycledNodesDetected}` : ""}
          </p>
        ) : null}
      </Section>
      {graph.historicalEvidence.length > 0 ? (
        <Section title={`Historical evidence (${graph.historicalEvidence.length})`}>
          <ol
            data-testid="graph-history"
            className="max-h-36 space-y-0.5 overflow-y-auto font-mono text-[10px]"
          >
            {graph.historicalEvidence.slice(-20).map((entry) => (
              <li key={`${entry.evidenceId}-${entry.supersededAtRevision}`} className="truncate">
                {entry.logicalId} v{entry.evidenceVersion} ({entry.reason} @rev{" "}
                {entry.supersededAtRevision}) · {entry.quote}
              </li>
            ))}
          </ol>
          {graph.truncatedHistory > 0 ? (
            <p className="mt-1 text-text-secondary-chrome">
              Evicted older entries: {graph.truncatedHistory}
            </p>
          ) : null}
        </Section>
      ) : null}
      <Section title={`Blocks (${blocks.length} of ${graph.blocks.length})`}>
        <div className="mb-2 flex gap-2">
          <select
            aria-label="Block kind"
            value={kind}
            onChange={(event) => onKind(event.target.value)}
            className="morph-focusable rounded-control border border-border bg-window px-1"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <input
            aria-label="Filter blocks"
            placeholder="Filter"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            className="morph-focusable min-w-0 flex-1 rounded-control border border-border bg-window px-2"
          />
        </div>
        <ol data-testid="graph-blocks" className="space-y-0.5">
          {blocks.slice(0, 400).map((b) => (
            <li key={b.id}>
              <button
                type="button"
                data-testid="graph-block"
                data-kind={b.kind}
                onClick={() => onSelect(b.id === selected ? null : b.id)}
                className={cn(
                  "morph-focusable w-full rounded-control px-1.5 py-0.5 text-left hover:bg-hover",
                  b.id === selected && "bg-selected",
                )}
              >
                <span className="mr-1 font-mono text-text-secondary-chrome">{b.kind}</span>
                {b.evidenceVersion > 1 ? <Flag>v{b.evidenceVersion}</Flag> : null}
                {b.duplicateOf ? <Flag>duplicate</Flag> : null}
                {b.instructionLike ? <Flag>instruction-like</Flag> : null}
                {b.kind === "dataset" && b.virtualized ? <Flag>virtualized</Flag> : null}
                {b.kind === "dataset" && b.collectionAmbiguous ? <Flag>ambiguous</Flag> : null}
                <span className="break-words">{preview(b).slice(0, 120)}</span>
                <span className="block font-mono text-[10px] text-text-secondary-chrome">
                  {b.logicalId} · {b.id} · v{b.evidenceVersion}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </Section>
      {block ? (
        <Section title="Block">
          <Provenance graph={graph} block={block} onSelect={onSelect} />
          {block.kind === "dataset" ? <DatasetPreview block={block} /> : null}
          <pre
            data-testid="graph-block-detail"
            className="max-h-80 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]"
          >
            {JSON.stringify(block, null, 2)}
          </pre>
        </Section>
      ) : null}
    </>
  );
}

function DatasetPreview({ block }: { block: Extract<GraphBlock, { kind: "dataset" }> }) {
  const fields = block.fields.slice(0, 5);
  const prevObsCount = block.records.filter((r) => r.presence === "previously-observed").length;
  return (
    <div className="mb-2 overflow-x-auto">
      <p className="mb-1 text-text-secondary-chrome">
        {block.records.length} records ({block.records.length - prevObsCount} present
        {prevObsCount > 0 ? `, ${prevObsCount} previously observed` : ""}
        {block.virtualized ? ", virtualized" : ""}
        {block.collectionAmbiguous ? ", ambiguous identity" : ""})
      </p>
      <table data-testid="graph-dataset" className="w-full border-collapse">
        <thead>
          <tr>
            <th className="border-border border-b px-1 text-left font-normal text-text-secondary-chrome">
              Identity
            </th>
            {fields.map((field) => (
              <th
                key={field.key}
                className="border-border border-b px-1 text-left font-normal text-text-secondary-chrome"
              >
                {field.label}
                {field.labelSource !== "markup" ? (
                  <span className="opacity-60"> ({field.labelSource})</span>
                ) : null}{" "}
                <span className="opacity-60" title="Inferred from the values">
                  {field.type}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.records.slice(0, 15).map((record) => (
            <tr
              key={record.id}
              className={record.presence !== "present" ? "opacity-65" : undefined}
            >
              <td className="border-border border-b px-1 align-top font-mono text-[10px]">
                {record.logicalId.slice(0, 11)} v{record.evidenceVersion}
                {record.presence === "previously-observed" ? " (prev)" : ""}
              </td>
              {fields.map((field, i) => (
                <td key={field.key} className="border-border border-b px-1 align-top">
                  {record.values[i]?.text ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Where a block sits and how to find it again on the page. */
function Provenance({
  graph,
  block,
  onSelect,
}: {
  graph: PageGraph;
  block: GraphBlock;
  onSelect: (id: string) => void;
}) {
  const sections = new Map(graph.sections.map((section) => [section.id, section]));
  const chain: string[] = [];
  for (let id = block.sectionId; id; id = sections.get(id)?.parentId ?? null)
    chain.unshift(sections.get(id)?.title ?? id);
  const locator = block.anchor.fragment
    ? `${graph.source.url.split("#")[0]}#${block.anchor.fragment}`
    : graph.source.url;
  return (
    <div data-testid="graph-provenance" className="mb-2">
      <Facts
        facts={[
          ["Logical id", block.logicalId],
          ["Evidence id", block.id],
          ["Evidence version", `v${block.evidenceVersion}`],
          ...(block.previousEvidenceId
            ? ([["Previous evidence", block.previousEvidenceId]] as [string, string][])
            : []),
          ["Revisions", `${block.firstSeenRevision} → ${block.lastSeenRevision}`],
          ["Presence", block.presence],
          ["Identity", `${block.identityStrategy} (${block.identityConfidence})`],
          ["Kind", block.kind],
          ["Order", block.order],
          ["Region", block.region],
          ["Section", chain.length > 0 ? chain.join(" › ") : "(none)"],
          ["Address", block.address],
          ["Content hash", block.contentHash],
          ["Locator", locator],
          ["Quote", block.anchor.quote],
          ["Capture", `${graph.captureId} · revision ${graph.source.captureRevision}`],
          ["Instruction-like", block.instructionLike ? "yes (inferred)" : "no"],
          ["Redacted secrets", block.redactedSecrets],
        ]}
      />
      {block.duplicateOf ? (
        <button
          type="button"
          className="morph-focusable mt-1 text-left underline"
          onClick={() => block.duplicateOf && onSelect(block.duplicateOf)}
        >
          Duplicate of {block.duplicateOf} (inferred)
        </button>
      ) : null}
    </div>
  );
}

function Flag({ children }: { children: React.ReactNode }) {
  return <span className="mr-1 rounded-control bg-hover px-1 text-[10px]">{children}</span>;
}

function preview(block: GraphBlock): string {
  switch (block.kind) {
    case "heading":
    case "paragraph":
    case "quote":
    case "code":
      return block.text;
    case "list":
      return block.items.map((item) => item.text).join(" · ");
    case "table":
      return `${block.caption ?? ""} ${block.columns.map((c) => c.label ?? "").join(" | ")} (${block.rows.length} rows)`;
    case "dataset":
      return `${block.fields.map((f) => f.label).join(" | ")} (${block.records.length} records)`;
    case "image":
      return block.alt ?? block.caption ?? block.src ?? "image";
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-border border-b px-3 py-2">
      <h3 className="mb-1 text-ui-strong">{title}</h3>
      {children}
    </section>
  );
}

function Facts({ facts, testId }: { facts: [string, string | number][]; testId?: string }) {
  return (
    <dl data-testid={testId} className="grid grid-cols-[auto_1fr] gap-x-3">
      {facts.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-text-secondary-chrome">{label}</dt>
          <dd className="truncate" title={String(value)}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
