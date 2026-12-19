"use client";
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
      <ol aria-label="Progress">
        {stages.map((label, i) => (
          <li
            key={label}
            data-stage={i < current ? "done" : i === current ? "current" : "next"}
            aria-current={i === current ? "step" : undefined}
          >
            {label}
          </li>
        ))}
      </ol>
      <small className="mv-elapsed">
        {Math.max(0, Math.floor((now - since) / 1000))} s elapsed
      </small>
    </div>
  );
}
