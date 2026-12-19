"use client";

import type { DatabaseStatus, Inspection, SnapshotKey } from "@morph/contracts";
import { Button } from "@morph/design-system";
import { useEffect, useRef, useState } from "react";
import { getBridge } from "../../lib/bridge";

import { AnalysisInspector } from "./analysis-inspector";

type Status = DatabaseStatus & { failedTabs: string[] };

export function ContextInspector({ activeId }: { activeId: string | null }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [pins, setPins] = useState<SnapshotKey[] | null>(null);
  const [objective, setObjective] = useState("");
  const [result, setResult] = useState<Inspection | null>(null);
  const [stale, setStale] = useState(false);
  const [pending, setPending] = useState(false);
  const generation = useRef(0);
  const inspected = useRef<SnapshotKey[]>([]);
  useEffect(() => {
    const api = getBridge()?.context;
    if (!api) return;
    let version = 0;
    function refresh(changedTab?: string) {
      const ticket = ++version;
      if (inspected.current.some((source) => source.tabId === changedTab)) {
        setStale(true);
        generation.current++;
        setPending(false);
        setResult(null);
      }
      void api
        ?.status()
        .then((response) => {
          if (ticket !== version) return;
          if (!response.ok) {
            setStatus(null);
            setError(response.error.message);
            return;
          }
          setStatus(response.value);
          setError("");
          setPins(
            (previous) =>
              previous?.filter((pin) =>
                response.value.snapshots.some((s) => s.key.snapshotId === pin.snapshotId),
              ) ?? null,
          );
        })
        .catch(() => {
          if (ticket === version) {
            setStatus(null);
            setError("Index unavailable.");
          }
        });
    }
    const unsubscribe = api.onChanged(refresh);
    refresh();
    return () => {
      version++;
      generation.current++;
      unsubscribe();
    };
  }, []);
  const sources =
    pins ?? status?.snapshots.filter((s) => s.key.tabId === activeId).map((s) => s.key) ?? [];
  function invalidate() {
    setStale(false);
    inspected.current = [];
    generation.current++;
    setPending(false);
    setResult(null);
    setError("");
  }
  async function inspect() {
    setStale(false);
    const ticket = ++generation.current;
    inspected.current = sources;
    setError("");
    setResult(null);
    setPending(true);
    try {
      const response = await getBridge()?.context.inspect({ objective, sources });
      if (ticket !== generation.current) return;
      if (response?.ok) setResult(response.value);
      else setError(response?.error.message ?? "Index unavailable.");
    } catch {
      if (ticket === generation.current) setError("Could not retrieve local evidence.");
    } finally {
      if (ticket === generation.current) setPending(false);
    }
  }
  return (
    <details
      data-testid="context-inspector"
      className="border-border border-b px-3 py-2 wrap-anywhere"
    >
      <summary className="morph-focusable cursor-pointer text-ui-strong">
        Local context · {status ? `SQLite ${status.sqlite} · FTS5` : error || "Checking index…"}
      </summary>
      {status ? (
        <div className="mt-2 grid gap-2">
          <p>
            Schema {status.schemaVersion} · Last write {status.writeMs.toFixed(1)} ms
          </p>
          {status.failedTabs.map((tab) => (
            <p key={tab} role="alert">
              Index unavailable for {tab}. Capture again.
            </p>
          ))}
          <fieldset className="grid gap-1">
            <legend className="mb-1 text-meta-strong">Source snapshots</legend>
            {!status.snapshots.length ? (
              <p>Capture a public page to index it for this session.</p>
            ) : null}
            {status.snapshots.map(({ key, title, retention, coverage, history }) => {
              const checked = sources.some((s) => s.snapshotId === key.snapshotId);
              return (
                <label
                  key={key.snapshotId}
                  className="flex cursor-pointer items-start gap-2 rounded-control bg-canvas p-2"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      invalidate();
                      setPins(
                        checked
                          ? sources.filter((s) => s.snapshotId !== key.snapshotId)
                          : [...sources, key],
                      );
                    }}
                  />
                  <span>
                    {title || key.tabId} · rev {key.captureRevision} · {retention} ·{" "}
                    {coverage.status} · {history} historical
                    <span className="block font-mono text-text-secondary-chrome">
                      {key.tabId} · {key.snapshotId}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <label className="grid gap-1">
            Objective
            <input
              className="morph-focusable rounded-control border border-border bg-canvas px-2 py-1 text-ui"
              maxLength={1000}
              value={objective}
              onChange={(event) => {
                invalidate();
                setObjective(event.target.value);
              }}
            />
          </label>
          {pending ? (
            <Button size="sm" onClick={invalidate}>
              Cancel retrieval
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={!objective.trim() || !sources.length}
              onClick={() => void inspect()}
            >
              Build context
            </Button>
          )}
          {error ? <p role="alert">{error}</p> : null}
          {stale ? <p role="status">Context stale. A selected source changed.</p> : null}
          {result ? <ContextResults result={result} /> : null}
        </div>
      ) : null}
    </details>
  );
}

function ContextResults({ result }: { result: Inspection }) {
  const { pack, search, searchMs, assemblyMs } = result;
  return (
    <>
      <p role="status">
        {pack.records.length} records · {new TextEncoder().encode(JSON.stringify(pack)).length}{" "}
        bytes · {pack.estimatedTokens.toLocaleString("en-US")} /{" "}
        {pack.budget.toLocaleString("en-US")} estimated tokens ·{" "}
        {pack.truncated ? "Truncated" : "Within limits"}
      </p>
      <p>
        Search {searchMs.toFixed(1)} ms · Assembly {assemblyMs.toFixed(1)} ms
      </p>
      <AnalysisInspector key={pack.requestId} pack={pack} />
      {pack.limitations.length ? <p>{pack.limitations.join(" · ")}</p> : null}
      {pack.excluded.map((e) => (
        <p key={e.tabId}>
          {e.tabId} · {e.notRetrieved} outside results · {e.duplicates} duplicates · {e.budget} over
          budget {e.searchLimited ? "· search limited" : ""}
        </p>
      ))}
      <details>
        <summary className="cursor-pointer">
          FTS5 results ({search.reduce((n, s) => n + s.hits.length, 0)})
        </summary>
        {search.map((s) => (
          <div key={s.source.key.snapshotId}>
            <p className="text-meta-strong">{s.source.title}</p>
            {s.hits.map((h) => (
              <p className="my-1" key={h.reference.id}>
                {h.lexical} · {h.text.slice(0, 180)}
                {h.text.length > 180 ? "…" : ""}
              </p>
            ))}
          </div>
        ))}
      </details>
      <div data-testid="ranked-records" className="grid gap-2">
        <h3 className="text-meta-strong">Ranked evidence · untrusted page text</h3>
        {[...pack.records]
          .sort((a, b) => a.rank - b.rank)
          .map((r) => (
            <details
              className="rounded-control bg-canvas p-2"
              key={r.reference.snapshotId + r.reference.id}
            >
              <summary className="cursor-pointer">
                #{r.rank} · {r.kind} · {r.score} · {r.reference.presence}
                {r.instructionLike ? " · instruction-like" : ""}
                <span className="block">{r.text}</span>
              </summary>
              <pre className="whitespace-pre-wrap font-mono">{JSON.stringify(r, null, 2)}</pre>
            </details>
          ))}
      </div>
    </>
  );
}
