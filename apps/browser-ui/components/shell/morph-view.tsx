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
import { ArrowUpRight, BookOpen, ChevronDown, RefreshCw, Sparkles, X } from "lucide-react";
import {
  Component,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getBridge } from "../../lib/bridge";
import {
  measureProfile,
  rememberedProfile,
  rememberProfile,
  semanticProfile,
} from "../../lib/layout-profile";
import { autoMorphCommand, updatePreferences, useShell } from "../../lib/store";
import { automaticObjective } from "../../lib/url";
import { Favicon } from "./favicon";
import { MorphSkeleton } from "./morph-skeleton";
import { Failure } from "./progress";

const BUSY = ["capturing", "analyzing", "generating", "streaming", "loading"];
/** Without any frame from main for this long, a busy view reports failure instead of waiting. */
const SILENCE_MS = 100_000;
/** One calm, non-technical announcement per stage for assistive technology. */
const announce: Record<string, string> = {
  capturing: "Morphing this page.",
  analyzing: "Morphing this page.",
  generating: "Preparing the interface.",
  streaming: "The interface is appearing.",
  loading: "Loading more from the page.",
};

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
  // One-time Gateway disclosure (P14E owner decision): once acknowledged, Morph starts without
  // asking, using an objective from the page's own title. Revocable in Settings › Morph.
  const acknowledged = useShell((s) => s.preferences?.morph.disclosureAcknowledged ?? false);
  const [choosing, setChoosing] = useState(false);
  const requested = useRef(false);
  const autoStart = useRef<() => void>(() => {});
  // The refinement composer rests as one compact row once a result exists (P14E).
  const [composing, setComposing] = useState(false);
  /** The objective of the request in flight, until its pack names the one main used. */
  const [requestedObjective, setRequestedObjective] = useState<string | null>(null);
  const objectiveField = useRef<HTMLTextAreaElement>(null);
  const refineNonce = useShell((s) => s.refineNonce);
  const setMorphActivity = useShell((s) => s.setMorphActivity);
  const latest = useRef<MorphEvent | undefined>(undefined);
  /**
   * P14G atomic refinement: the last completed result. A refinement in progress never replaces
   * it; main either commits the new result or restores this one.
   */
  const committedRef = useRef<MorphEvent | undefined>(undefined);
  const [committed, setCommitted] = useState<MorphEvent>();
  const heard = useRef(0);
  const [silent, setSilent] = useState<string | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(0);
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
        const kept = committedRef.current;
        if (
          next.state === "capturing" &&
          next.sequence === 1 &&
          next.generationId !== old?.generationId
        ) {
          latest.current = next;
        } else if (
          kept &&
          old &&
          next.generationId === kept.generationId &&
          next.generationId !== old.generationId
        ) {
          // Main restored the kept result after a refinement ended, or found it stale (P14G).
          if (next.sequence <= kept.sequence) return;
          if (next.state === "completed" && (!next.reused || next.program !== kept.program)) return;
          if (next.state !== "completed" && next.state !== "stale") return;
          if (next.pack && kept.pack && kept.pack.requestId !== next.pack.requestId) return;
          latest.current = { ...kept, ...next };
        } else {
          if (
            !old ||
            next.generationId !== old.generationId ||
            next.sequence !== old.sequence + 1 ||
            ["failed", "cancelled", "stale"].includes(old.state)
          )
            return;
          // A newer capture revision is accepted only with the same request carried onto it:
          // main proved the evidence unchanged (P14G rebase). Anything else stays rejected.
          if (old.captureRevision && old.captureRevision !== next.captureRevision) {
            const carried =
              next.captureRevision > old.captureRevision &&
              !!next.pack &&
              !!old.pack &&
              next.pack.requestId === old.pack.requestId &&
              (next.state !== "completed" || (!!next.reused && next.program === old.program));
            if (!carried) return;
          }
          if (next.pack && old.pack && old.pack.requestId !== next.pack.requestId) return;
          if (next.state === "completed" && !next.program && old.state !== "loading") return;
          latest.current = { ...old, ...next };
          if (next.state === "failed" || next.state === "cancelled") latest.current = next;
        }
        const now = latest.current;
        if (now?.state === "completed" && now.program && now.pack) {
          committedRef.current = now;
          setCommitted(now);
        } else if (now && kept && now.generationId === kept.generationId && now.state === "stale") {
          committedRef.current = undefined;
          setCommitted(undefined);
        }
        heard.current = Date.now();
        // Pipeline timings stay available to diagnostics, never in the normal view.
        performance.mark(`morph.${latest.current?.state ?? "unknown"}`);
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
  const state = event?.state;
  const busyNow = !!state && BUSY.includes(state);
  // Never an indefinite skeleton: a busy view with no frame from main eventually fails visibly.
  useEffect(() => {
    if (!busyNow || !generationId) return;
    setSilent(null);
    const timer = setInterval(() => {
      if (Date.now() - heard.current > SILENCE_MS) setSilent(generationId);
    }, 2000);
    return () => clearInterval(timer);
  }, [busyNow, generationId]);
  // Progressive replacement: count validated top-level blocks already on screen.
  const streamingNow = state === "streaming";
  useEffect(() => {
    const root = content.current;
    if (!root || !streamingNow) return;
    const count = () => setRendered(root.querySelector(".mu-stack")?.children.length ?? 0);
    count();
    const observer = new MutationObserver(count);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [streamingNow]);
  // Remember the validated structure of this page for the next skeleton (no content kept).
  const url = tab.url;
  const completedProgram = state === "completed" ? event?.program : undefined;
  // P14G: layouts are remembered per objective and per task, so a different objective on the same
  // page never inherits another objective's skeleton.
  const focusObjective = event?.pack?.objective ?? requestedObjective;
  const focusTask = event?.intent?.task;
  useEffect(() => {
    if (!completedProgram || !visible) return;
    const timer = setTimeout(() => {
      const stack = content.current?.querySelector(".mv-result .mu-stack");
      if (stack && stack.getBoundingClientRect().height > 0) {
        const profile = measureProfile(stack);
        if (profile) rememberProfile(url, profile, { objective: focusObjective, task: focusTask });
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [completedProgram, visible, url, focusObjective, focusTask]);
  // Read once per generation, so a profile remembered by the previous result applies to a refresh.
  // biome-ignore lint/correctness/useExhaustiveDependencies: generationId deliberately re-reads storage
  const remembered = useMemo(
    () => rememberedProfile(url, { objective: focusObjective, task: focusTask }),
    [url, generationId, focusObjective, focusTask],
  );
  const intentNow = event?.intent;
  const packNow = event?.pack;
  const profile = useMemo(
    () => remembered ?? semanticProfile(packNow, intentNow),
    [remembered, packNow, intentNow],
  );
  const cancel = useCallback(() => {
    if (generationId)
      void command({
        tabId,
        pageInstanceId: page,
        navigationEpoch: epoch,
        type: "cancel",
        generationId,
      });
  }, [tabId, page, epoch, generationId]);
  // The toolbar's compact Stop follows this view's generation in progress.
  useEffect(() => {
    if (busyNow && generationId)
      setMorphActivity(tabId, { generationId, pageInstanceId: page, navigationEpoch: epoch });
    else setMorphActivity(tabId, null);
  }, [busyNow, generationId, tabId, page, epoch, setMorphActivity]);
  useEffect(() => () => setMorphActivity(tabId, null), [tabId, setMorphActivity]);
  // "Refine" from the command palette opens the composer of the visible view.
  const firstNonce = useRef(refineNonce);
  useEffect(() => {
    if (refineNonce === firstNonce.current || !visible) return;
    setComposing(true);
    requestAnimationFrame(() => objectiveField.current?.focus());
  }, [refineNonce, visible]);
  // Keyboard cancellation while this view is busy and nothing else owns Escape.
  useEffect(() => {
    if (!visible || !busyNow) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || useShell.getState().overlay) return;
      e.preventDefault();
      cancel();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [visible, busyNow, cancel]);
  useEffect(() => {
    if (!visible || event || !acknowledged || choosing || requested.current) return;
    requested.current = true;
    autoStart.current();
  }, [visible, event, acknowledged, choosing]);
  if (!visible && !event) return null;
  const showCandidate =
    !!event?.benchmark?.program && variant?.generation === event.generationId && variant.candidate;
  const stalled = !!event && silent === event.generationId && busyNow;
  const busy = busyNow && !stalled;
  const ready = event?.state === "completed";
  const pack = event?.pack;
  const collections = event?.collections ?? [];
  const enabled = visible && ready;
  // Why Morph cannot start, in the user's words, with a title that says which case it is (P14H).
  const unavailable: { title: string; text: string } | null =
    api?.state !== "ready"
      ? {
          title: "Morph can't start right now",
          text: "Morph can't reach its local service right now. Browsing still works.",
        }
      : api.health.gatewayCredential !== "configured"
        ? {
            title: "Morph isn't set up",
            text: "Morph isn't set up in this build, so it can't build interfaces. Continue in Original.",
          }
        : !tab.url?.startsWith("https:")
          ? {
              title: "Morph works on public pages",
              text: "Only eligible public HTTPS pages can be processed.",
            }
          : api.health.generationPaused
            ? { title: "Morph is paused", text: "Morph is paused for now. Continue in Original." }
            : null;
  const err = unavailable?.text ?? null;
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
  const automatic = automaticObjective(tab.title, tab.url);
  const goal = (objective.trim() || pack?.objective || automatic).slice(0, 1000);
  /**
   * Sends one request. Every caller is an explicit user action shown beside the disclosure, or
   * the automatic start after the user acknowledged it; acknowledging is remembered once.
   */
  const start = (chosen = goal, auto = false) => {
    if (err || busy || !chosen) return;
    // This document has its request: the automatic start must never add a second one.
    requested.current = true;
    if (!acknowledged) void updatePreferences({ morph: { disclosureAcknowledged: true } });
    setInspect(null);
    setComposing(false);
    setChoosing(false);
    if (!auto) setObjective(chosen);
    setRequestedObjective(chosen);
    void command({
      ...identity(tab),
      generationId: crypto.randomUUID(),
      type: "start",
      objective: chosen,
      consent: true,
      // Main replaces the placeholder with an objective suited to the captured page (P14F).
      ...(auto ? { automatic: true } : {}),
    });
  };
  autoStart.current = () => {
    if (err || tab.lifecycle !== "ready") {
      requested.current = false;
      return;
    }
    start(automatic, true);
  };
  const retry = () => (objective.trim() ? start(objective.trim()) : start(automatic, true));
  // P14G: a refinement in progress, or one that just ended, shows the kept result meanwhile.
  const kept =
    committed && event && committed.generationId !== event.generationId ? committed : null;
  const refining = !!kept && busyNow;
  const previewing = refining && !!event?.program && event.state === "streaming";
  const ending = !!kept && !!event && ["failed", "cancelled"].includes(event.state);
  const terminal =
    !ending && (stalled || (event && ["failed", "cancelled", "stale"].includes(event.state)));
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
            onClick={() => openOverlay({ kind: "settings", section: "morph" })}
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
        <textarea
          ref={objectiveField}
          aria-label="Objective"
          maxLength={1000}
          rows={event ? 2 : 1}
          disabled={!!busy}
          value={objective}
          placeholder="What would you like to explore?"
          onChange={(e) => setObjective(e.target.value)}
          onKeyDown={(e) => {
            // Return sends (consent still required); Shift-Return adds a line.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          type="submit"
          className="mv-primary"
          disabled={!objective.trim() || !!busy || !!err}
        >
          {event ? (
            <>
              <RefreshCw size={16} />
              Refine
            </>
          ) : (
            "Morph"
          )}
        </button>
      </div>
      <p className="mv-disclosure" data-testid="morph-disclosure">
        Morph sends your objective and this tab’s eligible public content to OpenUI Gateway. Free
        models may use requests for training.
      </p>
      {autoControl}
      {(event || choosing) && (
        <button
          type="button"
          className="mv-collapse"
          onClick={() => (event ? setComposing(false) : setChoosing(false))}
        >
          Cancel
        </button>
      )}
    </form>
  );
  return (
    <div
      className="mv"
      hidden={!visible}
      data-testid="morph-view"
      data-state={event?.state ?? "idle"}
    >
      {/* Source identity only: the full address is already in the toolbar above. */}
      <header className="mv-head">
        <Favicon src={tab.favicon} size={16} />
        <div className="mv-title">
          <b>{tab.title || hostOf(tab.url ?? "")}</b>
        </div>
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
        err ? (
          <div className="mv-intro" data-testid="morph-unavailable">
            <h1>{unavailable?.title}</h1>
            <p>{err}</p>
            <button
              type="button"
              className="mv-primary"
              onClick={() => void switchView(tab, "original")}
            >
              Show Original
            </button>
          </div>
        ) : choosing ? (
          <div className="mv-intro">
            <h1>What should Morph focus on?</h1>
            <p>Use a few words from the page. Leave out private details.</p>
            {controls}
          </div>
        ) : !acknowledged ? (
          // Shown once ever: after Continue, Morph starts without asking.
          <section className="mv-consent" aria-label="Morph disclosure">
            <Sparkles size={18} aria-hidden />
            <p data-testid="morph-disclosure">
              Morph builds an interface from this page by sending its eligible public content to
              OpenUI Gateway. Free models may use requests for training.
            </p>
            <div className="mv-consent-actions">
              <button
                type="button"
                className="mv-primary"
                data-testid="morph-continue"
                onClick={() => start(automatic, true)}
              >
                Continue
              </button>
              <button
                type="button"
                data-testid="morph-choose"
                onClick={() => {
                  setObjective(automatic);
                  setChoosing(true);
                  requestAnimationFrame(() => objectiveField.current?.select());
                }}
              >
                Choose Focus…
              </button>
            </div>
          </section>
        ) : (
          <div className="mv-body">
            <div className="mv-scroll">
              <div className="mv-content">
                <MorphSkeleton blocks={profile.blocks} />
              </div>
            </div>
          </div>
        )
      ) : (
        <>
          <div className="mv-body">
            <div className="mv-scroll">
              <div className="mv-content" ref={content}>
                <p className="mv-sr" role="status" aria-live="polite">
                  {busy ? (announce[event.state] ?? "") : ""}
                </p>
                {terminal ? (
                  <Failure
                    kind={stalled ? "failed" : (event.state as "failed" | "cancelled" | "stale")}
                    message={stalled ? "No response from the desktop process." : event.message}
                    onRetry={retry}
                    onOriginal={() => void switchView(tab, "original")}
                  />
                ) : (
                  !busy &&
                  !ending &&
                  event.message && (
                    <div className="mv-status" role="status">
                      <span>
                        {event.automatic ? "Auto Morph · " : ""}
                        {event.message}
                      </span>
                    </div>
                  )
                )}
                {(refining || ending) && (
                  <div className="mv-refining" role="status" data-testid="refining">
                    <span>
                      {ending
                        ? event.state === "cancelled"
                          ? "Refinement stopped. Your previous result is unchanged."
                          : "The refinement could not be completed. Your previous result is unchanged."
                        : previewing
                          ? "Preview of the refinement. It replaces your result only once it is complete and checked."
                          : `Refining: “${event.pack?.objective ?? objective}”. Your current result stays until the new one is ready.`}
                    </span>
                    {refining && (
                      <button type="button" onClick={cancel}>
                        Stop
                      </button>
                    )}
                  </div>
                )}
                {busy &&
                  !kept &&
                  event.state !== "loading" &&
                  !(event.program && event.state === "streaming") && (
                    <MorphSkeleton blocks={profile.blocks} />
                  )}
                {/* Results share one keyed list: a kept result keeps its local state while a
                    refinement runs and when it is restored (P14G). */}
                {[
                  ...(kept?.program && kept.pack ? [{ shown: kept, live: false }] : []),
                  ...(pack &&
                  event.program &&
                  ["streaming", "completed", "loading", "stale"].includes(event.state)
                    ? [{ shown: event, live: true }]
                    : []),
                ].map(({ shown, live }) => {
                  const data = shown.pack;
                  const program = shown.program;
                  if (!data || !program) return null;
                  const items = shown.collections ?? [];
                  const preview = live && !!kept;
                  return (
                    <RenderBoundary key={shown.generationId}>
                      <div
                        className={preview ? "mv-preview" : "mv-result"}
                        hidden={!live && previewing}
                        data-testid={preview ? "morph-preview" : undefined}
                      >
                        {preview && <p className="mv-sr">Preview, not yet checked.</p>}
                        <Generated
                          enabled={live && enabled}
                          streaming={shown.state === "streaming"}
                          program={(live && showCandidate && shown.benchmark?.program) || program}
                          records={data.records}
                          sources={surfaceSources(data)}
                          collections={items}
                          inspect={setInspect}
                          open={(alias) =>
                            open(
                              alias,
                              resolveItem(data.records, alias, items).target ? "target" : "source",
                            )
                          }
                          load={load}
                          media={media}
                          {...(shown.intent ? { intent: shown.intent } : {})}
                          {...(data.requirements ? { requirements: data.requirements } : {})}
                        />
                      </div>
                    </RenderBoundary>
                  );
                })}
                {event.state === "streaming" && event.program && !kept && (
                  <MorphSkeleton
                    blocks={profile.blocks}
                    offset={Math.min(rendered, profile.blocks.length - 1)}
                  />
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
          {!busy &&
            (composing ? (
              // biome-ignore lint/a11y/noStaticElementInteractions: Escape anywhere in the composer closes it.
              <footer
                className="mv-composer"
                data-testid="refine-composer"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setComposing(false);
                  }
                }}
              >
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
            ) : (
              <footer className="mv-refine">
                <button
                  type="button"
                  data-testid="refine-toggle"
                  aria-expanded={false}
                  aria-label="Refine this experience"
                  onClick={() => {
                    setComposing(true);
                    requestAnimationFrame(() => objectiveField.current?.focus());
                  }}
                >
                  <Sparkles size={16} aria-hidden />
                  <span className="mv-refine-label">Refine</span>
                  <span className="mv-refine-goal">{pack?.objective ?? objective}</span>
                  <ChevronDown size={16} aria-hidden className="rotate-180" />
                </button>
              </footer>
            ))}
        </>
      )}
    </div>
  );
}
