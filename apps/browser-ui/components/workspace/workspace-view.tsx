"use client";

import { resolveItem } from "@morph/action-engine";
import { sameSnapshot, type WorkspaceSource } from "@morph/contracts";
import { Generated } from "@morph/openui-runtime";
import { ArrowUpRight, BookOpen, RefreshCw, X } from "lucide-react";
import { Component, type ReactNode, useCallback, useRef, useState } from "react";
import { tabsById, useShell } from "../../lib/store";
import {
  hostOf,
  sourceIneligibility,
  sourceRef,
  useWorkspaces,
  workspaceCommand,
  workspaceMedia,
} from "../../lib/workspaces";
import { Favicon } from "../shell/favicon";
import { surfaceSources } from "../shell/morph-view";
import { Failure, Progress } from "../shell/progress";
import { WorkspaceComposer } from "./workspace-composer";

const busyStates = new Set(["capturing", "confirming", "analyzing", "generating", "streaming"]);
const statusText: Record<WorkspaceSource["status"], string> = {
  pending: "Waiting",
  capturing: "Reading…",
  captured: "Ready",
  excluded: "Not used",
  navigated: "Navigated away",
  closed: "Closed",
  updated: "Changed",
};

class RenderBoundary extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <p role="alert">This workspace could not be displayed. Refresh to try again.</p>
    ) : (
      this.props.children
    );
  }
}

/** S04 workspace: the objective, its exact source set, the generated app and its evidence. */
export function WorkspaceView({ workspaceId }: { workspaceId: string }) {
  const event = useWorkspaces((s) => s.items[workspaceId]);
  const show = useWorkspaces((s) => s.show);
  const remove = useWorkspaces((s) => s.remove);
  const snapshot = useShell((s) => s.snapshot);
  const showMessage = useShell((s) => s.showMessage);
  const [inspect, setInspect] = useState<string | null>(null);
  const started = useRef<{ generationId: string; at: number } | null>(null);
  // Stable per generation, so rendered images resolve once rather than on every render.
  const generationId = event?.generationId;
  const media = useCallback(
    (asset: string) =>
      generationId
        ? workspaceMedia(workspaceId, generationId, asset)
        : Promise.resolve({ status: "unavailable" as const, asset, reason: "stale" as const }),
    [workspaceId, generationId],
  );
  if (!event) return null;
  if (started.current?.generationId !== event.generationId)
    started.current = { generationId: event.generationId, at: Date.now() };
  const tabs = tabsById(snapshot);
  const busy = busyStates.has(event.state);
  const ready = event.state === "completed";
  const { pack } = event;
  const collections = event.collections ?? [];
  // Only the validated plan's compare pairings for this generation, never other relationships.
  const pairs = (event.intent?.relationships ?? []).filter((r) => r.intent === "compare");
  const indexOf = (source: WorkspaceSource) =>
    pack && source.key
      ? pack.sources.findIndex((s) => source.key && sameSnapshot(s.key, source.key)) + 1
      : 0;
  const open = (alias: string, destination: "source" | "target") => {
    if (ready)
      void workspaceCommand({
        type: "open",
        workspaceId,
        generationId: event.generationId,
        eventId: crypto.randomUUID(),
        alias,
        destination,
      }).then((ok) => ok && show(null));
  };
  // Refresh is explicit: it re-reads the same tabs as they are now, never other tabs. A tab that
  // closed or became unusable is still sent by its old identity, so main names it and asks
  // before continuing with fewer sources instead of silently dropping it (AD-47).
  const current = event.sources.map((s) => {
    const tab = tabs.get(s.tabId);
    return tab && !sourceIneligibility(tab)
      ? sourceRef(tab)
      : { tabId: s.tabId, pageInstanceId: s.pageInstanceId, navigationEpoch: s.navigationEpoch };
  });
  const decide = (type: "continue" | "cancel") =>
    void workspaceCommand({ type, workspaceId, generationId: event.generationId });
  const refresh = () => {
    if (busy || !current.length) return;
    setInspect(null);
    void workspaceCommand({
      type: "start",
      workspaceId,
      generationId: crypto.randomUUID(),
      title: event.title,
      objective: event.objective,
      sources: current,
      consent: true,
    });
  };
  const close = () => {
    void workspaceCommand({ type: "close", workspaceId }).then(() => remove(workspaceId));
  };
  return (
    <div className="mv ws" data-testid="workspace-view" data-state={event.state}>
      <header className="mv-head">
        <div className="mv-title">
          <b>{event.title}</b>
          <span className="ws-objective">{event.objective}</span>
        </div>
        {ready && pack && (
          <button
            type="button"
            aria-pressed={inspect !== null}
            onClick={() => setInspect(inspect === null ? "" : null)}
          >
            <BookOpen size={16} />
            Sources
          </button>
        )}
        {busy ? (
          <button
            type="button"
            onClick={() =>
              void workspaceCommand({
                type: "cancel",
                workspaceId,
                generationId: event.generationId,
              })
            }
          >
            Stop
          </button>
        ) : (
          <button type="button" onClick={refresh} disabled={!current.length}>
            <RefreshCw size={16} />
            Refresh
          </button>
        )}
        <button type="button" aria-label="Close workspace" onClick={close}>
          <X size={16} />
        </button>
      </header>
      <ol className="ws-strip" aria-label="Sources">
        {event.sources.map((source) => {
          const index = indexOf(source);
          const tab = tabs.get(source.tabId);
          return (
            <li key={source.tabId} data-status={source.status}>
              <span className="mu-source-index">{index ? `S${index}` : "—"}</span>
              <Favicon src={tab?.favicon ?? null} size={16} />
              <span className="ws-tab-text">
                <b>{source.title || hostOf(source.url) || "Source"}</b>
                <small>
                  {statusText[source.status]}
                  {source.status === "captured" && pack
                    ? ` · ${source.evidence} ${source.evidence === 1 ? "passage" : "passages"} sent`
                    : ""}
                  {source.reason ? ` · ${source.reason}` : ""}
                </small>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mv-body">
        <div className="mv-scroll">
          <div className="mv-content">
            {busy && event.state !== "confirming" && (
              <Progress state={event.state} since={started.current.at} />
            )}
            {event.message && (
              <div
                className="mv-status"
                role={event.state === "confirming" ? "alert" : "status"}
                data-testid="workspace-status"
              >
                {event.state === "failed" ? (
                  <Failure message={event.message} workspace />
                ) : (
                  <span>{event.message}</span>
                )}
                {event.state === "confirming" && (
                  <span className="ws-decide">
                    <button type="button" onClick={() => decide("continue")}>
                      Continue with {event.sources.filter((s) => s.status === "captured").length} of{" "}
                      {event.sources.length}
                    </button>
                    <button type="button" onClick={() => decide("cancel")}>
                      Stop
                    </button>
                  </span>
                )}
                {(event.state === "stale" || event.state === "failed") && current.length > 0 && (
                  <button type="button" onClick={refresh}>
                    <RefreshCw size={16} />
                    {event.state === "stale" ? "Refresh" : "Try again"}
                  </button>
                )}
              </div>
            )}
            {pack && event.program && ["streaming", "completed", "stale"].includes(event.state) && (
              <RenderBoundary key={event.generationId}>
                <Generated
                  enabled={ready}
                  streaming={event.state === "streaming"}
                  program={event.program}
                  records={pack.records}
                  sources={surfaceSources(pack)}
                  collections={collections}
                  pairs={pairs}
                  inspect={setInspect}
                  open={(alias) =>
                    open(
                      alias,
                      resolveItem(pack.records, alias, collections).target ? "target" : "source",
                    )
                  }
                  load={() => showMessage("Loading more records is available in single-tab Morph.")}
                  media={media}
                />
              </RenderBoundary>
            )}
          </div>
        </div>
        {ready && pack && inspect !== null && (
          <aside aria-label="Evidence by source">
            <div className="mv-status">
              <b>Sources · {pack.records.length} passages sent</b>
              <button type="button" aria-label="Close evidence" onClick={() => setInspect(null)}>
                <X size={16} />
              </button>
            </div>
            {inspect && (
              <button type="button" onClick={() => setInspect("")}>
                All sources
              </button>
            )}
            {pack.sources.map((info, i) => {
              const aliases = (
                inspect ? [inspect] : pack.records.map((_, n) => `e${n + 1}`)
              ).filter((alias) => {
                try {
                  return sameSnapshot(
                    resolveItem(pack.records, alias, collections).record.reference,
                    info.key,
                  );
                } catch {
                  return false;
                }
              });
              if (!aliases.length) return null;
              const held = collections.filter((c) => sameSnapshot(c.key, info.key));
              return (
                <section key={info.key.snapshotId} aria-label={`Source ${i + 1}`}>
                  <h3 className="mu-source">
                    <span className="mu-source-index">S{i + 1}</span>
                    {info.title || hostOf(info.url)}
                  </h3>
                  <small>
                    Read at {new Date(info.capturedAt).toLocaleTimeString()} ·{" "}
                    {info.coverage.status === "complete" ? "whole page" : "part of the page"}
                    {held.length
                      ? ` · ${held.reduce((n, c) => n + c.records.length, 0)} items shown from this device`
                      : ""}
                  </small>
                  {aliases.map((alias) => {
                    const item = resolveItem(pack.records, alias, collections);
                    const ref = item.record.reference;
                    return (
                      <article key={alias}>
                        <small>
                          {alias.startsWith("c") ? `#${alias.split(":")[1]}` : alias.slice(1)} ·{" "}
                          {item.label}
                        </small>
                        <p>{item.text}</p>
                        {ref.presence === "present" ? (
                          <>
                            <button type="button" onClick={() => open(alias, "source")}>
                              View source <ArrowUpRight size={16} />
                            </button>
                            {item.target && (
                              <button type="button" onClick={() => open(alias, "target")}>
                                Open {hostOf(item.target)}
                                <ArrowUpRight size={16} />
                              </button>
                            )}
                          </>
                        ) : (
                          <small>Previously observed</small>
                        )}
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </aside>
        )}
      </div>
      {event.metrics && ready && (
        <footer className="ws-meta">
          <small>
            {pack?.records.length ?? 0} records sent from {pack?.sources.length ?? 0} sources ·{" "}
            {(event.metrics.durationMs / 1000).toFixed(1)} s
          </small>
        </footer>
      )}
    </div>
  );
}

export function WorkspaceLayer() {
  const view = useWorkspaces((s) => s.view);
  if (!view) return null;
  return (
    <div className="ws-layer">
      {view.kind === "compose" ? (
        <WorkspaceComposer />
      ) : (
        <WorkspaceView workspaceId={view.workspaceId} />
      )}
    </div>
  );
}
