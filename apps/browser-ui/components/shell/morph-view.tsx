"use client";
import { resolveItem } from "@morph/action-engine";
import {
  type ContextPack,
  type MediaResult,
  type MorphCommand,
  type MorphEvent,
  morphEventSchema,
  type TabSnapshot,
} from "@morph/contracts";
import { Generated } from "@morph/openui-runtime";
import { ArrowUpRight, BookOpen, RefreshCw, X } from "lucide-react";
import { Component, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { getBridge } from "../../lib/bridge";
import { autoMorphCommand, useShell } from "../../lib/store";
import { Favicon } from "./favicon";
import { Failure, Progress } from "./progress";

function identity(tab: TabSnapshot) {
  return {
    tabId: tab.id,
    pageInstanceId: tab.pageInstanceId,
    navigationEpoch: tab.navigationEpoch,
  };
}
async function command(request: MorphCommand) {
  try {
    const result = await getBridge()?.generation.command(request);
    if (result?.ok) return true;
    useShell.getState().showMessage(result?.error.message ?? "Desktop unavailable.");
  } catch {
    useShell.getState().showMessage("The desktop connection was interrupted.");
  }
  return false;
}
/** "google/gemini-4-neon-free" → "Neon". Model ids come from validated generation metrics. */
function modelName(model: string | undefined) {
  const word = model
    ?.split("/")
    .at(-1)
    ?.split("-")
    .find((part) => /^[a-z]{4,}$/.test(part) && part !== "gemini" && part !== "free");
  return word ? word[0]?.toUpperCase() + word.slice(1) : "Model";
}
/** Resolves one registered image of a generation through main. Never a URL. */
async function requestMedia(
  request: Parameters<NonNullable<ReturnType<typeof getBridge>>["generation"]["media"]>[0],
): Promise<MediaResult> {
  try {
    const result = await getBridge()?.generation.media(request);
    if (result?.ok) return result.value;
  } catch {
    // Reported below as an unavailable image with its source still reachable.
  }
  return { status: "unavailable", asset: request.asset, reason: "network" };
}
/** Source titles and hosts come from the pinned pack, never from generated text. */
export function surfaceSources(pack: ContextPack) {
  return pack.sources.map((s) => ({ key: s.key, title: s.title, host: hostOf(s.url) }));
}
function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "source";
  }
}
export const switchView = (tab: TabSnapshot, mode: "original" | "morph") =>
  command({ type: "view", mode, ...identity(tab) });

class RenderBoundary extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <p role="alert">This interface could not be displayed. Refresh or return to Original.</p>
    ) : (
      this.props.children
    );
  }
}

// Mounted surfaces preserve local React state while hidden. A new document unmounts its predecessor.
export function MorphViews({ active }: { active: TabSnapshot | null }) {
  const tabs = useShell((s) => s.snapshot?.tabs);
  return tabs?.map((tab) => (
    <MorphView
      key={`${tab.id}:${tab.pageInstanceId}:${tab.navigationEpoch}`}
      tab={tab}
      visible={tab.id === active?.id && tab.viewMode === "morph"}
    />
  ));
}
function MorphView({ tab, visible }: { tab: TabSnapshot; visible: boolean }) {
  const api = useShell((s) => s.api);
  const [event, setEvent] = useState<MorphEvent>();
  const [objective, setObjective] = useState("");
  const [inspect, setInspect] = useState<string | null>(null);
  // AD-51 benchmark: which validated program of the same plan is shown. Primary by default.
  const [variant, setVariant] = useState<{ generation: string; candidate: boolean } | null>(null);
  const [consent, setConsent] = useState(false);
  const latest = useRef<MorphEvent | undefined>(undefined);
  const since = useRef(0);
  const autoMorph = useShell((s) => s.autoMorph);
  const openOverlay = useShell((s) => s.openOverlay);
  const { id, pageInstanceId, navigationEpoch } = tab;
  useEffect(
    () =>
      getBridge()?.generation.onProgress((raw) => {
        if (
          raw.tabId !== id ||
          raw.pageInstanceId !== pageInstanceId ||
          raw.navigationEpoch !== navigationEpoch
        )
          return;
        const parsed = morphEventSchema.safeParse(raw);
        if (!parsed.success) return;
        const next = parsed.data;
        const source = next.pack?.sources[0]?.key;
        if (
          next.pack &&
          (next.pack.mode !== "single" ||
            !source ||
            source.tabId !== id ||
            source.pageInstanceId !== pageInstanceId ||
            source.navigationEpoch !== navigationEpoch ||
            source.captureRevision !== next.captureRevision)
        )
          return;
        const old = latest.current;
        if (
          next.state === "capturing" &&
          next.sequence === 1 &&
          next.generationId !== old?.generationId
        ) {
          latest.current = next;
          since.current = Date.now();
        } else {
          if (
            !old ||
            next.generationId !== old.generationId ||
            next.sequence !== old.sequence + 1 ||
            ["failed", "cancelled", "stale"].includes(old.state) ||
            (old.captureRevision && old.captureRevision !== next.captureRevision)
          )
            return;
          if (next.pack && old.pack && old.pack.requestId !== next.pack.requestId) return;
          if (next.state === "completed" && !next.program && old.state !== "loading") return;
          latest.current = { ...old, ...next };
          if (next.state === "failed" || next.state === "cancelled") latest.current = next;
        }
        setEvent(latest.current);
      }),
    [id, pageInstanceId, navigationEpoch],
  );
  const generationId = event?.generationId;
  const tabId = tab.id;
  const page = tab.pageInstanceId;
  const epoch = tab.navigationEpoch;
  const media = useCallback(
    (asset: string) =>
      generationId
        ? requestMedia({
            tabId,
            pageInstanceId: page,
            navigationEpoch: epoch,
            generationId,
            asset,
          })
        : Promise.resolve<MediaResult>({ status: "unavailable", asset, reason: "stale" }),
    [tabId, page, epoch, generationId],
  );
  if (!visible && !event) return null;
  const showCandidate =
    !!event?.benchmark?.program && variant?.generation === event.generationId && variant.candidate;
  const busy =
    event && ["capturing", "analyzing", "generating", "streaming", "loading"].includes(event.state);
  const ready = event?.state === "completed";
  const pack = event?.pack;
  const collections = event?.collections ?? [];
  const source = pack?.sources[0];
  const enabled = visible && ready;
  const err =
    api?.state !== "ready"
      ? "The local API is unavailable. Browsing still works."
      : api.health.gatewayCredential !== "configured"
        ? "Gateway credential unavailable in this build. Continue in Original."
        : !tab.url?.startsWith("https:")
          ? "Only eligible public HTTPS pages can be processed."
          : api.health.generationPaused
            ? "Gateway benchmarking is paused. Continue in Original."
            : null;
  const action = event && {
    ...identity(tab),
    generationId: event.generationId,
    captureRevision: event.captureRevision,
  };
  const open = (alias: string, destination: "source" | "target") => {
    if (enabled && action)
      void command({ ...action, type: "open", eventId: crypto.randomUUID(), alias, destination });
  };
  const load = () => {
    if (enabled && action) void command({ ...action, type: "load", eventId: crypto.randomUUID() });
  };
  const goal = (objective.trim() || pack?.objective || "").slice(0, 1000);
  const start = () => {
    if (err || busy || !goal) return;
    if (!consent) {
      useShell.getState().showMessage("Confirm sending this page below to continue.");
      return;
    }
    setInspect(null);
    setConsent(false);
    if (!objective.trim()) setObjective(goal);
    void command({
      ...identity(tab),
      generationId: crypto.randomUUID(),
      type: "start",
      objective: goal,
      consent: true,
    });
  };
  const terminal = event && ["failed", "cancelled", "stale"].includes(event.state);
  let origin: string | null = null;
  try {
    origin = tab.url?.startsWith("https:") ? new URL(tab.url).origin : null;
  } catch {
    origin = null;
  }
  const site = origin ? autoMorph?.sites.find((s) => s.origin === origin) : undefined;
  // Auto Morph for this site: consent is the objective the user chooses here (AD-47).
  const autoControl = origin && !err && (
    <div className="mv-auto" data-testid="auto-morph-site">
      {!autoMorph?.enabled ? (
        <>
          <span>Auto Morph is off.</span>
          <button
            type="button"
            className="mv-auto-action"
            onClick={() => openOverlay({ kind: "settings", section: "general" })}
          >
            Settings
          </button>
        </>
      ) : site ? (
        <>
          <span>
            Auto Morph is on for {new URL(site.origin).hostname} · “{site.objective}”
          </span>
          <button
            type="button"
            className="mv-auto-action"
            onClick={() => void autoMorphCommand({ type: "remove", origin: site.origin })}
          >
            Turn off for this site
          </button>
        </>
      ) : (
        <button
          type="button"
          className="mv-auto-action"
          disabled={!goal}
          onClick={() =>
            void autoMorphCommand({ type: "allow", ...identity(tab), objective: goal })
          }
        >
          Auto Morph {new URL(origin).hostname} with this objective
        </button>
      )}
    </div>
  );
  const controls = (
    <form
      className="mv-form"
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
    >
      <div className="mv-query">
        <input
          aria-label="Objective"
          maxLength={1000}
          disabled={!!busy}
          value={objective}
          placeholder="What would you like to explore?"
          onChange={(e) => setObjective(e.target.value)}
        />
        <button
          type="submit"
          className="mv-primary"
          disabled={!consent || !objective.trim() || !!busy || !!err}
        >
          {event ? (
            <>
              <RefreshCw size={16} />
              Refresh
            </>
          ) : (
            "Morph this page"
          )}
        </button>
      </div>
      <label>
        <input
          type="checkbox"
          checked={consent}
          disabled={!!busy || !!err}
          onChange={(e) => setConsent(e.target.checked)}
        />
        Send this objective and eligible public content from this tab to OpenUI Gateway. Free models
        may use requests for training.
      </label>
      {autoControl}
    </form>
  );
  return (
    <div
      className="mv"
      hidden={!visible}
      data-testid="morph-view"
      data-state={event?.state ?? "idle"}
    >
      <header className="mv-head">
        <Favicon src={tab.favicon} size={20} />
        <div className="mv-title">
          <b>{tab.title || tab.url}</b>
          <span>{tab.url}</span>
        </div>
        {source && (
          <small>
            {new Date(source.capturedAt).toLocaleTimeString()} · {source.coverage.status} capture
            {pack?.truncated ? " · selected excerpts" : ""}
          </small>
        )}
        {ready && event?.benchmark && (
          <fieldset className="mv-variant" aria-label="Generation model">
            {[false, true].map((candidate) => (
              <button
                key={String(candidate)}
                type="button"
                aria-pressed={showCandidate === candidate}
                disabled={candidate && !event.benchmark?.program}
                title={
                  candidate && !event.benchmark?.program
                    ? "Candidate output was invalid"
                    : undefined
                }
                onClick={() => setVariant({ generation: event.generationId, candidate })}
              >
                {modelName(candidate ? event.benchmark?.model : event.metrics?.model)}
              </button>
            ))}
          </fieldset>
        )}
        {ready && (
          <button type="button" onClick={() => setInspect(inspect === null ? "" : null)}>
            <BookOpen size={16} />
            Sources
          </button>
        )}
      </header>
      {!event ? (
        <div className="mv-intro">
          <h1>Explore this page</h1>
          <p>
            {err ??
              "Describe what matters to you using a few words from the page. Leave out private details."}
          </p>
          {!err && controls}
        </div>
      ) : (
        <>
          <div className="mv-body">
            <div className="mv-scroll">
              <div className="mv-content">
                {busy && event.state !== "loading" && (
                  <Progress state={event.state} since={since.current} />
                )}
                {(event.message || busy || terminal) && (
                  <div className="mv-status" role="status">
                    {event.state === "failed" ? (
                      <Failure message={event.message} />
                    ) : (
                      <span>
                        {event.automatic ? "Auto Morph · " : ""}
                        {event.message}
                      </span>
                    )}
                    {terminal && (
                      <button type="button" onClick={start} disabled={!goal || !!err || !consent}>
                        <RefreshCw size={16} />
                        Try again
                      </button>
                    )}
                    {busy && (
                      <button
                        type="button"
                        onClick={() =>
                          void command({
                            ...identity(tab),
                            type: "cancel",
                            generationId: event.generationId,
                          })
                        }
                      >
                        Stop
                      </button>
                    )}
                  </div>
                )}
                {pack &&
                  event.program &&
                  ["streaming", "completed", "loading", "stale"].includes(event.state) && (
                    <RenderBoundary key={event.generationId}>
                      <Generated
                        enabled={enabled}
                        streaming={event.state === "streaming"}
                        program={(showCandidate && event.benchmark?.program) || event.program}
                        records={pack.records}
                        sources={surfaceSources(pack)}
                        collections={collections}
                        inspect={setInspect}
                        open={(alias) =>
                          open(
                            alias,
                            resolveItem(pack.records, alias, collections).target
                              ? "target"
                              : "source",
                          )
                        }
                        load={load}
                        media={media}
                        {...(event.intent ? { intent: event.intent } : {})}
                        {...(pack.requirements ? { requirements: pack.requirements } : {})}
                      />
                    </RenderBoundary>
                  )}
                {ready && !event.program?.includes("LoadMore(") && (
                  <button type="button" className="mv-load" onClick={load}>
                    Load more
                  </button>
                )}
              </div>
            </div>
            {ready && pack && inspect !== null && (
              <aside aria-label="Source inspection">
                <div className="mv-status">
                  <b>Sources · {pack.records.length}</b>
                  <button type="button" aria-label="Close sources" onClick={() => setInspect(null)}>
                    <X size={16} />
                  </button>
                </div>
                {pack.limitations.length > 0 && (
                  <small>{pack.limitations.map((x) => x.replaceAll("-", " ")).join(" · ")}</small>
                )}
                {inspect && (
                  <button type="button" onClick={() => setInspect("")}>
                    All sources
                  </button>
                )}
                {(inspect ? [inspect] : pack.records.map((_, i) => `e${i + 1}`)).map((alias) => {
                  const item = resolveItem(pack.records, alias, collections);
                  const ref = item.record.reference;
                  return (
                    <article key={alias}>
                      <small>
                        {alias.startsWith("c") ? `#${alias.split(":")[1]}` : alias.slice(1)} ·{" "}
                        {item.label} · revision {ref.captureRevision}
                      </small>
                      <p>{item.text}</p>
                      {ref.presence === "present" ? (
                        <>
                          <button type="button" onClick={() => open(alias, "source")}>
                            View source <ArrowUpRight size={16} />
                          </button>
                          {item.target && (
                            <button type="button" onClick={() => open(alias, "target")}>
                              Open {new URL(item.target).hostname}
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
              </aside>
            )}
          </div>
          {!busy && (
            <footer>
              {event.intent && (
                <div className="mv-suggest">
                  <small>Refine with</small>
                  {Array.from(new Set(event.intent.interactions)).map((x) => (
                    <button
                      key={x}
                      type="button"
                      onClick={() =>
                        setObjective(
                          `${x.replaceAll("-", " ")} · ${pack?.objective ?? ""}`.slice(0, 1000),
                        )
                      }
                    >
                      {x.replaceAll("-", " ")}
                    </button>
                  ))}
                </div>
              )}
              {controls}
            </footer>
          )}
        </>
      )}
    </div>
  );
}
