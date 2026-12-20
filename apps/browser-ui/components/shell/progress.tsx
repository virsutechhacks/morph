"use client";
import { Check, Circle, CircleAlert, CircleDot } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Real processing stages, in order. Each maps to a state that main reports when that stage
 * actually starts. There is no percentage and no simulated completion: only the current stage
 * and the elapsed time since the request began.
 */
const stages = [
  "Understanding page",
  "Preparing relevant evidence",
  "Generating interface",
  "Rendering",
] as const;
const stageOf: Record<string, number> = {
  capturing: 0,
  analyzing: 1,
  generating: 2,
  streaming: 3,
};

export function Progress({ state, since }: { state: string; since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const current = stageOf[state];
  if (current === undefined) return null;
  return (
    <div className="mv-progress" data-testid="progress">
      <div className="mv-stage">
        <strong aria-live="polite">{stages[current]}</strong>
        <small className="mv-elapsed">
          {Math.max(0, Math.floor((now - since) / 1000))} s elapsed
        </small>
      </div>
      <ol aria-label="Progress">
        {stages.map((label, i) => (
          <li
            key={label}
            data-stage={i < current ? "done" : i === current ? "current" : "next"}
            aria-current={i === current ? "step" : undefined}
          >
            {i < current ? (
              <Check aria-hidden size={16} />
            ) : i === current ? (
              <CircleDot aria-hidden size={16} />
            ) : (
              <Circle aria-hidden size={14} />
            )}
            {label}
          </li>
        ))}
      </ol>
      {state !== "streaming" && (
        <div aria-hidden="true" className="mv-skeleton">
          <div />
          <div />
          <div />
          <div />
        </div>
      )}
    </div>
  );
}

const copy = {
  failed: {
    title: "Morph couldn’t finish this page",
    body: "Your page is unchanged. Try again, or keep reading the original.",
  },
  cancelled: {
    title: "Morph stopped",
    body: "No interface was built. The original page is unchanged, and you can start again whenever you like.",
  },
  stale: {
    title: "The page changed",
    body: "This result no longer matches the page. Refresh to use the latest content.",
  },
} as const;
export function Failure({
  message,
  workspace = false,
  kind = "failed",
  onRetry,
  onOriginal,
}: {
  message: string;
  workspace?: boolean;
  kind?: keyof typeof copy;
  onRetry?: () => void;
  onOriginal?: () => void;
}) {
  const text = workspace
    ? {
        title: "The workspace couldn’t be created",
        body: "Review the selected sources and try again. You can still browse each tab.",
      }
    : copy[kind];
  return (
    <div className="mv-failure" data-kind={kind} role={kind === "failed" ? "alert" : "status"}>
      <CircleAlert size={20} aria-hidden />
      <div>
        <h2>{text.title}</h2>
        <p>{text.body}</p>
        {(onRetry || onOriginal) && (
          <div className="mv-failure-actions">
            {onRetry && (
              <button type="button" className="mv-primary" onClick={onRetry}>
                {kind === "stale" ? "Refresh" : "Try again"}
              </button>
            )}
            {onOriginal && (
              <button type="button" onClick={onOriginal}>
                Back to original
              </button>
            )}
          </div>
        )}
        {kind === "failed" && message && (
          <details>
            <summary>Technical details</summary>
            <p>{message}</p>
          </details>
        )}
      </div>
    </div>
  );
}
