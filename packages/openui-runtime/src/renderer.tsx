"use client";
import { initialQuery, type Query } from "@morph/action-engine";
import { type MediaResult, mediaRegistry, sameSnapshot } from "@morph/contracts";
import { library, Surface, type SurfaceState } from "@morph/openui-library";
import { Renderer } from "@openuidev/react-lang";
import { useCallback, useMemo, useRef, useState } from "react";
import { validateProgram } from "./validate.js";

type Props = Omit<SurfaceState, "update" | "query" | "canSelect" | "assets"> & {
  program: string;
  enabled: boolean;
  streaming: boolean;
};
export function Generated({ program, enabled, streaming, media, ...surface }: Props) {
  const [query, setQuery] = useState<Query>(initialQuery);
  const { records, sources, collections } = surface;
  // The registry is derived from the pinned records, exactly as API, validator and main derive it.
  const assets = useMemo(() => mediaRegistry(records), [records]);
  // One request per asset for this surface; components sharing an image share its result.
  const cache = useRef(new Map<string, Promise<MediaResult>>());
  const load = useCallback(
    (asset: string) => {
      if (!media)
        return Promise.resolve<MediaResult>({
          status: "unavailable",
          asset,
          reason: "unregistered",
        });
      let pending = cache.current.get(asset);
      if (!pending) {
        const request = media(asset);
        pending = request;
        cache.current.set(asset, request);
        // A transient failure is not kept for this surface: a later mount asks main again.
        void request.then((result) => {
          if (
            result.status === "unavailable" &&
            ["network", "timeout", "status"].includes(result.reason) &&
            cache.current.get(asset) === request
          )
            cache.current.delete(asset);
        });
      }
      return pending;
    },
    [media],
  );
  const safe = useMemo(
    () =>
      validateProgram(program, records, true, {
        sources: sources.map((s) => s.key),
        collections: collections.map((c) => ({
          alias: c.alias,
          source: sources.findIndex((s) => sameSnapshot(s.key, c.key)) + 1,
          available: c.records.length,
          host: c.host,
        })),
      }),
    [program, records, sources, collections],
  );
  return (
    <Surface.Provider
      value={{
        ...surface,
        assets,
        ...(media ? { media: load } : {}),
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
