"use client";

import type { TabSnapshot } from "@morph/contracts";
import { cn, Icon } from "@morph/design-system";
import {
  ArrowLeft,
  ArrowRight,
  Layers,
  type LucideIcon,
  PanelLeftOpen,
  RotateCw,
  ShieldAlert,
  Square,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getBridge } from "../../lib/bridge";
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
  const nav = (
    icon: LucideIcon,
    label: string,
    testId: string,
    disabled: boolean,
    run: () => void,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testId}
      disabled={disabled}
      className="chrome-button"
      onClick={run}
    >
      <Icon icon={icon} size={18} />
    </button>
  );
  return (
    <header
      data-testid="toolbar"
      className={cn("tb morph-drag @container", sidebarHidden ? "pl-[78px]" : "pl-1")}
    >
      {sidebarHidden ? (
        <button
          type="button"
          aria-label="Show sidebar (⇧⌘L)"
          title="Show sidebar (⇧⌘L)"
          className="chrome-button morph-no-drag"
          onClick={toggleSidebar}
        >
          <Icon icon={PanelLeftOpen} size={18} />
        </button>
      ) : null}
      <div className="tb-nav morph-no-drag">
        {nav(ArrowLeft, "Back (⌘[)", "back-button", !tab?.canGoBack, () => {
          if (tab) void runCommand({ type: "tab.back", tabId: tab.id });
        })}
        {nav(ArrowRight, "Forward (⌘])", "forward-button", !tab?.canGoForward, () => {
          if (tab) void runCommand({ type: "tab.forward", tabId: tab.id });
        })}
        {loading
          ? nav(X, "Stop loading (⌘.)", "stop-button", false, () => {
              if (tab) void runCommand({ type: "tab.stop", tabId: tab.id });
            })
          : nav(RotateCw, "Reload (⌘R)", "reload-button", !live, () => {
              if (tab) void runCommand({ type: "tab.reload", tabId: tab.id });
            })}
      </div>
      <AddressField tab={tab} />
      {tab && <ModeSwitch tab={tab} />}
      <button
        type="button"
        aria-label="New workspace from tabs"
        title="New workspace from tabs"
        data-testid="workspace-button"
        className="chrome-button morph-no-drag tb-wide"
        onClick={() => useWorkspaces.getState().show({ kind: "compose" })}
      >
        <Icon icon={Layers} size={18} />
      </button>
      <Notice tab={tab} />
      {loading ? (
        <div
          role="progressbar"
          aria-label="Loading page"
          data-testid="loading-indicator"
          className="tb-progress"
        >
          <div className="morph-progress" />
        </div>
      ) : null}
    </header>
  );
}

/**
 * The signature Original / Morph control. Switching never reloads the page or starts a
 * generation; while one runs for this document, a compact Stop sits beside the switch.
 */
function ModeSwitch({ tab }: { tab: TabSnapshot }) {
  const mode = tab.viewMode ?? "original";
  const activity = useShell((s) => s.morphActivity[tab.id]);
  const busy =
    !!activity &&
    activity.pageInstanceId === tab.pageInstanceId &&
    activity.navigationEpoch === tab.navigationEpoch;
  const morphable = tab.lifecycle === "ready";
  return (
    <div className="morph-no-drag flex items-center">
      {/* biome-ignore lint/a11y/useSemanticElements: a two-state view switch, each a pressed button. */}
      <div className="mode" data-mode={mode} role="group" aria-label="View">
        <span className="mode-thumb" aria-hidden />
        <button
          type="button"
          title="Original: the live page, exactly as the site serves it"
          aria-pressed={mode === "original"}
          onClick={() => void switchView(tab, "original")}
        >
          Original
        </button>
        <button
          type="button"
          title={
            morphable
              ? "Morph: an interface built from this page for your objective"
              : "Morph is available once the page has loaded"
          }
          aria-pressed={mode === "morph"}
          disabled={!morphable}
          onClick={() => void switchView(tab, "morph")}
        >
          <span className={cn("mode-mark", busy && "mode-busy")} aria-hidden />
          Morph
        </button>
      </div>
      {busy && activity ? (
        <button
          type="button"
          className="chrome-button mode-stop"
          aria-keyshortcuts="Escape"
          title="Stop generating (Esc in Morph)"
          data-testid="morph-stop"
          onClick={() =>
            void getBridge()?.generation.command({
              type: "cancel",
              tabId: tab.id,
              pageInstanceId: tab.pageInstanceId,
              navigationEpoch: tab.navigationEpoch,
              generationId: activity.generationId,
            })
          }
        >
          <Icon icon={Square} size={16} className="scale-75 fill-current" />
          Stop
        </button>
      ) : null}
    </div>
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
      className="tb-address morph-no-drag"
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
        <span className="tb-insecure" data-testid="insecure-indicator">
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
          data-masked={(!editing && parts) || undefined}
        />
        {!editing && parts ? (
          // The true origin, shown first and in full weight; only the path is de-emphasized.
          <span aria-hidden className="tb-origin">
            <b>{parts.host}</b>
            <span>{parts.rest}</span>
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
      className="overlay-surface popover-in morph-no-drag flex max-w-[40%] shrink items-center gap-1.5 py-1 pr-1 pl-2.5 text-meta"
    >
      <span className="truncate">{tab.notice.message}</span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => void runCommand({ type: "tab.dismiss-notice", tabId: tab.id })}
        className="chrome-button size-6 min-w-6 p-0"
      >
        <Icon icon={X} size={16} />
      </button>
    </div>
  );
}
