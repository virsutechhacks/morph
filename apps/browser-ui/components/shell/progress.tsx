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

export function Failure({ message, workspace = false }: { message: string; workspace?: boolean }) {
  return (
    <div className="mv-failure">
      <CircleAlert size={20} aria-hidden />
      <div>
        <h2>
          {workspace ? "The workspace couldn’t be created" : "Morph couldn’t finish this page"}
        </h2>
        <p>
          {workspace
            ? "Review the selected sources and try again. You can still browse each tab."
            : "You can return to Original now. To try again, review your objective and confirm sharing below."}
        </p>
        <details>
          <summary>Technical details</summary>
          <p>{message}</p>
        </details>
      </div>
    </div>
  );
}
