"use client";

import type { TabSnapshot } from "@morph/contracts";
import { cn, Icon, IconButton } from "@morph/design-system";
import {
  ArrowLeft,
  ArrowRight,
  Layers,
  PanelLeftOpen,
  RotateCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { runCommand, useShell } from "../../lib/store";
import { splitUrl } from "../../lib/url";
import { toggleSidebar } from "../../lib/use-shell-sync";
import { useWorkspaces } from "../../lib/workspaces";
import { switchView } from "./morph-view";

/** Navigation toolbar (44 px). Controls are enabled only when main reports they can act. */
export function Toolbar({
  tab,
  sidebarHidden,
}: {
  tab: TabSnapshot | null;
  sidebarHidden: boolean;
}) {
  const live = tab !== null && tab.lifecycle !== "new";
  const loading = tab?.loading === true && tab.lifecycle === "loading";
  return (
    <header
      data-testid="toolbar"
      className={cn(
        "morph-drag relative flex h-11 shrink-0 items-center gap-1 pr-2",
        sidebarHidden ? "pl-[78px]" : "pl-1",
      )}
    >
      {sidebarHidden ? (
        <IconButton
          icon={PanelLeftOpen}
          label="Show sidebar (⇧⌘L)"
          className="morph-no-drag text-text-secondary-chrome"
          onClick={toggleSidebar}
        />
      ) : null}
      <div className="morph-no-drag flex items-center gap-0.5">
        <IconButton
          icon={ArrowLeft}
          label="Back (⌘[)"
          data-testid="back-button"
          disabled={!tab?.canGoBack}
          onClick={() => tab && void runCommand({ type: "tab.back", tabId: tab.id })}
        />
        <IconButton
          icon={ArrowRight}
          label="Forward (⌘])"
          data-testid="forward-button"
          disabled={!tab?.canGoForward}
          onClick={() => tab && void runCommand({ type: "tab.forward", tabId: tab.id })}
        />
        {loading ? (
          <IconButton
            icon={X}
            label="Stop loading (⌘.)"
            data-testid="stop-button"
            onClick={() => tab && void runCommand({ type: "tab.stop", tabId: tab.id })}
          />
        ) : (
          <IconButton
            icon={RotateCw}
            label="Reload (⌘R)"
            data-testid="reload-button"
            disabled={!live}
            onClick={() => tab && void runCommand({ type: "tab.reload", tabId: tab.id })}
          />
        )}
      </div>
      <AddressField tab={tab} />
      {tab && (
        <div className="morph-no-drag mv-switch">
          {(["original", "morph"] as const).map((mode) => (
            <button
              key={mode}
              title={
                mode === "original"
                  ? "Return to the live page"
                  : "Explore captured content in Morph"
              }
              type="button"
              disabled={mode === "morph" && tab.lifecycle !== "ready"}
              aria-pressed={(tab.viewMode ?? "original") === mode}
              onClick={() => void switchView(tab, mode)}
            >
              {mode === "morph" ? "Morph" : "Original"}
            </button>
          ))}
        </div>
      )}
      <IconButton
        icon={Layers}
        label="New workspace from tabs"
        data-testid="workspace-button"
        className="morph-no-drag text-text-secondary-chrome"
        onClick={() => useWorkspaces.getState().show({ kind: "compose" })}
      />
      <Notice tab={tab} />
      {loading ? (
        <div
          role="progressbar"
          aria-label="Loading page"
          data-testid="loading-indicator"
          className="pointer-events-none absolute right-2 bottom-0 left-1 h-0.5 overflow-hidden rounded-full"
        >
          <div className="morph-progress h-full w-2/5 rounded-full bg-text-secondary-chrome/60" />
        </div>
      ) : null}
    </header>
  );
}

function AddressField({ tab }: { tab: TabSnapshot | null }) {
  const focusNonce = useShell((s) => s.addressFocusNonce);
  const openOverlay = useShell((s) => s.openOverlay);
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const url = tab?.lifecycle === "new" ? null : (tab?.url ?? null);

  useEffect(() => {
    if (focusNonce === 0) return;
    if (!tab || tab.lifecycle === "new") {
      openOverlay({ kind: "palette", mode: "current" });
      return;
    }
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusNonce, tab, openOverlay]);

  const parts = url ? splitUrl(url) : null;
  return (
    <form
      className="morph-no-drag mx-1.5 flex h-8 min-w-0 flex-1 items-center gap-2 rounded-menu border border-transparent bg-elevated px-3 transition-colors duration-(--morph-duration-press) focus-within:border-focus-ring focus-within:bg-canvas hover:border-border"
      onSubmit={(event) => {
        event.preventDefault();
        const input = draft.trim();
        if (!input) return;
        inputRef.current?.blur();
        if (tab) void runCommand({ type: "tab.navigate", tabId: tab.id, input });
        else void runCommand({ type: "tab.create", input });
      }}
    >
      {parts?.insecure ? (
        <span
          className="flex shrink-0 items-center gap-1 text-meta-strong text-warning"
          data-testid="insecure-indicator"
        >
          <Icon icon={ShieldAlert} size={16} />
          Not secure
        </span>
      ) : null}
      <div className="relative flex h-full min-w-0 flex-1 items-center">
        <input
          ref={inputRef}
          aria-label="Address and search"
          data-testid="address-field"
          spellCheck={false}
          autoComplete="off"
          placeholder="Search or enter address"
          value={editing ? draft : (url ?? "")}
          onFocus={(event) => {
            setDraft(url ?? "");
            setEditing(true);
            const target = event.currentTarget;
            requestAnimationFrame(() => target.select());
          }}
          onBlur={() => setEditing(false)}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setDraft(url ?? "");
              event.currentTarget.blur();
            }
          }}
          className={cn(
            "h-full w-full min-w-0 bg-transparent font-mono text-ui text-text-primary outline-none placeholder:font-sans placeholder:text-text-secondary-chrome",
            !editing && parts && "text-transparent",
          )}
        />
        {!editing && parts ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 flex min-w-0 items-center overflow-hidden font-mono text-ui"
          >
            <span className="max-w-full shrink-0 truncate font-medium text-text-primary">
              {parts.host}
            </span>
            <span className="truncate text-text-secondary-chrome">{parts.rest}</span>
          </span>
        ) : null}
      </div>
    </form>
  );
}

function Notice({ tab }: { tab: TabSnapshot | null }) {
  if (!tab?.notice) return null;
  return (
    <div
      role="status"
      data-testid="tab-notice"
      className="morph-no-drag morph-popover flex max-w-[40%] shrink items-center gap-1.5 rounded-control border border-border bg-elevated py-1 pr-1 pl-2.5 text-meta text-text-primary"
    >
      <span className="truncate">{tab.notice.message}</span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => void runCommand({ type: "tab.dismiss-notice", tabId: tab.id })}
        className="morph-focusable inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] text-text-secondary-chrome hover:bg-hover"
      >
        <Icon icon={X} size={16} />
      </button>
    </div>
  );
}
