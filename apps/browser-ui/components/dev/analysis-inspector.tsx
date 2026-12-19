"use client";

import type { AnalysisEvent, ContextPack } from "@morph/contracts";
import { Button } from "@morph/design-system";
import { useEffect, useRef, useState } from "react";
import { getBridge } from "../../lib/bridge";
import { useShell } from "../../lib/store";

export function AnalysisInspector({ pack }: { pack: ContextPack }) {
  const api = useShell((s) => s.api);
  const [consent, setConsent] = useState(false);
  const [event, setEvent] = useState<AnalysisEvent | null>(null);
  const [error, setError] = useState("");
  const active = useRef<string | null>(null);
  const pending = event && ["queued", "analyzing", "validating"].includes(event.state);
  const metrics = event?.metrics;
  const health = api?.state === "ready" ? api.health : null;
  const blocked = !pack.records.length
    ? "No matching evidence."
    : !health
      ? "Backend unavailable."
      : health.gatewayCredential === "missing"
        ? "Gateway credential missing in the backend."
        : null;
  useEffect(() => {
    const bridge = getBridge()?.analysis;
    const unsubscribe = bridge?.onProgress((next) => {
      if (active.current === next.generationId && pack.requestId === next.requestId) setEvent(next);
    });
    return () => {
      unsubscribe?.();
      const generationId = active.current;
      active.current = null;
      if (generationId)
        void bridge
          ?.cancel({ generationId })
          .catch(() => useShell.getState().showMessage("Could not confirm analysis cancellation."));
    };
  }, [pack.requestId]);
  async function start() {
    if (active.current || blocked || !consent) return;
    const generationId = crypto.randomUUID();
    active.current = generationId;
    setConsent(false);
    setError("");
    setEvent({ generationId, requestId: pack.requestId, state: "queued", metrics: null });
    try {
      const response = await getBridge()?.analysis.start({
        generationId,
        requestId: pack.requestId,
        consent: true,
        context: { objective: pack.objective, sources: pack.sources.map((s) => s.key) },
      });
      if (active.current !== generationId) return;
      if (
        response?.ok &&
        response.value.generationId === generationId &&
        response.value.requestId === pack.requestId
      )
        setEvent(response.value);
      else {
        setEvent(null);
        setError(
          response && !response.ok ? response.error.message : "No matching analysis result.",
        );
      }
    } catch {
      if (active.current === generationId) {
        setEvent(null);
        setError("Analysis unavailable.");
      }
    } finally {
      if (active.current === generationId) active.current = null;
    }
  }
  async function cancel() {
    const generationId = active.current;
    if (!generationId) return;
    try {
      const result = await getBridge()?.analysis.cancel({ generationId });
      if (!result?.ok && active.current === generationId)
        setError("Cancellation was not confirmed.");
    } catch {
      setError("Cancellation was not confirmed.");
    }
  }
  return (
    <section
      aria-label="Semantic analysis"
      className="grid gap-2 rounded-control border border-border bg-canvas p-3"
    >
      <h3 className="text-ui-strong">Semantic analysis</h3>
      <p className="font-mono text-text-secondary-chrome">
        Pack {pack.requestId}
        <br />
        {health?.models.analysis}
      </p>
      <p>
        OpenUI Gateway will receive your objective and selected public evidence. Promotional free
        models may use request data for training. Exclude private, signed-in or sensitive
        information.
      </p>
      <ul>
        {pack.sources.map((source) => (
          <li key={source.key.snapshotId}>
            {source.url} · rev {source.key.captureRevision}
          </li>
        ))}
      </ul>
      {blocked ? <p>{blocked}</p> : null}
      {pending ? (
        <Button size="sm" onClick={() => void cancel()}>
          Cancel analysis
        </Button>
      ) : (
        <>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={consent}
              disabled={!!blocked}
              onChange={(e) => setConsent(e.target.checked)}
            />
            I authorize external processing of this public context, including one repair if needed.
          </label>
          <Button size="sm" disabled={!!blocked || !consent} onClick={() => void start()}>
            Analyze selection
          </Button>
        </>
      )}
      {event ? (
        <p role="status" className="text-meta-strong">
          {event.state}
          {metrics ? ` · ${metrics.durationMs.toFixed(0)} ms · Cache ${metrics.cache}` : ""}
        </p>
      ) : null}
      {metrics ? (
        <div className="grid gap-1">
          <p>
            Evidence {metrics.evidence} · {metrics.attempts} attempts · {metrics.consumed} / 6
            requests consumed
          </p>
          {metrics.estimated ? (
            <p>
              Estimated tokens · {metrics.estimated.evidence} evidence ·{" "}
              {metrics.estimated.overhead} prompt overhead · {metrics.estimated.output} output limit
            </p>
          ) : null}
          {metrics.usage.length ? (
            <p>
              {metrics.usage
                .map(
                  (u, i) =>
                    `Provider report ${i + 1} · ${u.prompt} input · ${u.completion} output · ${u.total} total`,
                )
                .join(" / ")}
            </p>
          ) : (
            <p>No provider token report</p>
          )}
        </div>
      ) : null}
      {event && "error" in event ? (
        <p role="alert">
          {event.error.code} · {event.error.message}
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {event?.state === "completed" ? (
        <details>
          <summary className="cursor-pointer text-meta-strong">
            Validated semantic plan · {event.plan.bindings.length} references
          </summary>
          <pre className="whitespace-pre-wrap font-mono">{JSON.stringify(event.plan, null, 2)}</pre>
        </details>
      ) : null}
    </section>
  );
}
