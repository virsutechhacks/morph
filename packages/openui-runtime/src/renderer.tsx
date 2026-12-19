"use client";
import { initialQuery, type Query } from "@morph/action-engine";
import { library, Surface, type SurfaceState } from "@morph/openui-library";
import { Renderer } from "@openuidev/react-lang";
import { useMemo, useState } from "react";
import { validateProgram } from "./validate.js";

type Props = Omit<SurfaceState, "update" | "query"> & {
  program: string;
  enabled: boolean;
  streaming: boolean;
};
export function Generated({ program, enabled, streaming, ...surface }: Props) {
  const [query, setQuery] = useState<Query>(initialQuery);
  const safe = useMemo(() => validateProgram(program, surface.records), [program, surface.records]);
  return (
    <Surface.Provider
      value={{
        ...surface,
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
