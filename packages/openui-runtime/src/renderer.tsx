"use client";
import { initialQuery, type Query } from "@morph/action-engine";
import { sameSnapshot } from "@morph/contracts";
import { library, Surface, type SurfaceState } from "@morph/openui-library";
import { Renderer } from "@openuidev/react-lang";
import { useMemo, useState } from "react";
import { validateProgram } from "./validate.js";

type Props = Omit<SurfaceState, "update" | "query" | "canSelect"> & {
  program: string;
  enabled: boolean;
  streaming: boolean;
};
export function Generated({ program, enabled, streaming, ...surface }: Props) {
  const [query, setQuery] = useState<Query>(initialQuery);
  const { records, sources, collections } = surface;
  const safe = useMemo(
    () =>
      validateProgram(program, records, true, {
        sources: sources.map((s) => s.key),
        collections: collections.map((c) => ({
          alias: c.alias,
          source: sources.findIndex((s) => sameSnapshot(s.key, c.key)) + 1,
          available: c.records.length,
        })),
      }),
    [program, records, sources, collections],
  );
  return (
    <Surface.Provider
      value={{
        ...surface,
        canSelect: safe.includes("Selection("),
        query,
        update: (patch) => setQuery((previous) => ({ ...previous, ...patch })),
      }}
    >
      <div className="mu" inert={!enabled} aria-busy={streaming}>
        <Renderer
          library={library}
          response={safe}
          isStreaming={streaming}
          toolProvider={null}
          publishObservability={false}
        />
      </div>
    </Surface.Provider>
  );
}
