"use client";

import type { ApiConnectionState, AppInfo, ThemeState } from "@morph/contracts";
import { useEffect, useState } from "react";
import { getBridge } from "../lib/bridge";

export type DesktopStatus =
  | { connected: false }
  | {
      connected: true;
      info: AppInfo | null;
      theme: ThemeState | null;
      api: ApiConnectionState | null;
      error: string | null;
    };

/** Reads real state from the desktop bridge; reports "disconnected" honestly when absent. */
export function useDesktopStatus(): DesktopStatus {
  const [status, setStatus] = useState<DesktopStatus>({ connected: false });
  useEffect(() => {
    const bridge = getBridge();
    if (!bridge) return;
    let active = true;
    void Promise.all([bridge.app.getInfo(), bridge.theme.get(), bridge.api.getState()]).then(
      ([info, theme, api]) => {
        if (!active) return;
        const failure = [info, theme, api].find((r) => !r.ok);
        setStatus({
          connected: true,
          info: info.ok ? info.value : null,
          theme: theme.ok ? theme.value : null,
          api: api.ok ? api.value : null,
          error: failure && !failure.ok ? failure.error.message : null,
        });
      },
    );
    const offTheme = bridge.theme.onChanged((theme) =>
      setStatus((s) => (s.connected ? { ...s, theme } : s)),
    );
    const offApi = bridge.api.onStateChanged((api) =>
      setStatus((s) => (s.connected ? { ...s, api } : s)),
    );
    return () => {
      active = false;
      offTheme();
      offApi();
    };
  }, []);
  return status;
}
