"use client";

import { useDesktopStatus } from "../components/use-desktop-status";

/**
 * Foundation status page. Reports real bridge/API state only.
 * The browser shell (S01) is implemented by F01–F03; this page is not the product UI.
 */
export default function FoundationPage() {
  const status = useDesktopStatus();
  const api = status.connected ? status.api : null;
  return (
    <main className="mx-auto flex min-h-full max-w-xl flex-col justify-center gap-6 p-12">
      <header className="flex flex-col gap-1">
        <h1 className="text-heading-md text-text-primary">MORPH</h1>
        <p className="text-ui text-text-secondary-chrome">
          Foundation build. The browser shell, Morph View and workspaces are not implemented yet.
        </p>
      </header>
      <dl className="grid grid-cols-[160px_1fr] gap-x-4 gap-y-2 rounded-menu border border-border bg-elevated p-4 text-ui">
        <dt className="text-text-secondary-chrome">Desktop bridge</dt>
        <dd data-testid="bridge-state">
          {status.connected ? "connected" : "disconnected (not running inside the desktop app)"}
        </dd>
        <dt className="text-text-secondary-chrome">App version</dt>
        <dd className="font-mono">{status.connected && status.info ? status.info.version : "-"}</dd>
        <dt className="text-text-secondary-chrome">Theme</dt>
        <dd>
          {status.connected && status.theme
            ? `${status.theme.preference} → ${status.theme.resolved}`
            : "-"}
        </dd>
        <dt className="text-text-secondary-chrome">Local API</dt>
        <dd data-testid="api-state">{api ? api.state : "-"}</dd>
        <dt className="text-text-secondary-chrome">Gateway key</dt>
        <dd data-testid="gateway-credential">
          {api?.state === "ready" ? api.health.gatewayCredential : "-"}
        </dd>
      </dl>
      {status.connected && status.error ? (
        <p className="text-ui text-error">{status.error}</p>
      ) : null}
      <a
        className="morph-focusable w-fit rounded-control text-ui text-text-secondary underline"
        href="/dev/design-system/"
      >
        Design-system verification surface (development only)
      </a>
    </main>
  );
}
