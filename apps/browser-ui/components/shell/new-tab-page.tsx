"use client";

import { resolveNavigationInput, searchEngineLabels } from "@morph/browser-core";
import { defaultBrowserPreferences, type TabSnapshot } from "@morph/contracts";
import { Icon } from "@morph/design-system";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { runCommand, useShell } from "../../lib/store";
import { hostOf } from "../../lib/url";
import { Favicon } from "./favicon";

/** New-tab page: wordmark, positioning line, search/URL entry, real favorites and recent sites. */
export function NewTabPage({ tab }: { tab: TabSnapshot | null }) {
  const snapshot = useShell((s) => s.snapshot);
  const engine = useShell(
    (s) => s.preferences?.search.engine ?? defaultBrowserPreferences.search.engine,
  );
  const overlay = useShell((s) => s.overlay);
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const recent = (snapshot?.recentSites ?? []).slice(0, 8);
  const favorites = snapshot?.favorites ?? [];
  const space = snapshot?.spaces.find((s) => s.id === snapshot.activeSpaceId);

  useEffect(() => {
    if (!overlay) inputRef.current?.focus();
  }, [overlay]);

  const go = (input: string) => {
    if (tab) void runCommand({ type: "tab.navigate", tabId: tab.id, input });
    else void runCommand({ type: "tab.create", input });
  };

  const target = value.trim() ? resolveNavigationInput(value, engine) : null;

  return (
    <div
      data-testid="new-tab-page"
      className="flex h-full w-full flex-col items-center overflow-y-auto px-8 pt-[clamp(56px,16vh,160px)] pb-12 font-(family-name:--morph-font-system)"
    >
      <h1 className="flex select-none items-center gap-2.5 font-semibold text-[15px] text-text-primary leading-5 tracking-[0.22em]">
        <svg viewBox="0 0 64 64" width="26" height="26" aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="var(--morph-accent)" />
          <path
            d="M13 46V18l19 20 19-20v28M24 46V30m16 16V30"
            stroke="var(--morph-accent-foreground)"
            strokeWidth="4"
            strokeLinejoin="round"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
        MORPH
      </h1>
      <p className="mt-3 text-center text-ui text-text-secondary" data-testid="new-tab-intro">
        The web gives you pages. MORPH turns them into tools.
      </p>
      {recent.length === 0 ? (
        // First run: what the two modes are, once, before any site is visited (P14G).
        <p
          className="mt-1.5 max-w-[460px] text-center text-meta text-text-secondary"
          data-testid="new-tab-modes"
        >
          Original shows the page as its site made it. Morph builds an interface for what you want
          to learn, compare or decide, citing the page for every claim.
        </p>
      ) : null}
      <form
        className="mt-7 w-full max-w-[560px]"
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) go(value);
        }}
      >
        <label className="flex h-12 items-center gap-3 rounded-[14px] border border-border bg-elevated px-4 transition-[box-shadow,background-color] duration-(--morph-duration-hover) focus-within:bg-canvas focus-within:shadow-[0_0_0_2px_var(--morph-focus-ring),0_6px_20px_-8px_rgb(0_0_0/0.18)]">
          <Icon icon={Search} size={18} className="shrink-0 text-text-secondary" />
          <input
            ref={inputRef}
            aria-label="Search or enter address"
            data-testid="new-tab-input"
            value={value}
            spellCheck={false}
            autoComplete="off"
            placeholder={`Search ${searchEngineLabels[engine]} or enter an address`}
            onChange={(event) => setValue(event.currentTarget.value)}
            className="h-full min-w-0 flex-1 bg-transparent text-ui-lg text-text-primary outline-none placeholder:text-text-secondary"
          />
        </label>
        <p className="mt-2 h-4 px-1 text-meta text-text-secondary" aria-live="polite">
          {!target && space ? `Opens in ${space.name}` : null}
          {target?.kind === "rejected"
            ? "MORPH opens web pages only."
            : target?.kind === "url"
              ? `Open ${hostOf(target.url)}`
              : target?.kind === "search"
                ? `Search ${searchEngineLabels[engine]}`
                : ""}
        </p>
      </form>

      <div className="mt-4 grid w-full max-w-[560px] gap-7">
        {favorites.length > 0 ? (
          <section aria-labelledby="ntp-favorites">
            <h2 id="ntp-favorites" className="mb-2 px-1 text-ui-strong text-text-secondary">
              Favorites
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(124px,1fr))] gap-2">
              {favorites.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => void runCommand({ type: "favorite.open", favoriteId: f.id })}
                  className="morph-focusable flex items-center gap-2.5 rounded-[10px] bg-elevated px-3 py-2.5 text-left text-meta-strong text-text-primary transition-colors duration-(--morph-duration-hover) hover:bg-hover"
                >
                  <Favicon src={f.favicon} size={20} />
                  <span className="min-w-0 truncate">{f.title || hostOf(f.url)}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <section aria-labelledby="ntp-recent">
          <h2 id="ntp-recent" className="mb-2 px-1 text-ui-strong text-text-secondary">
            Recent
          </h2>
          {recent.length === 0 ? (
            <p className="px-1 text-ui text-text-secondary" data-testid="recent-empty">
              Sites you visit will appear here.
            </p>
          ) : (
            <ul className="flex flex-col" data-testid="recent-list">
              {recent.map((site) => (
                <li key={site.url}>
                  <button
                    type="button"
                    onClick={() => go(site.url)}
                    className="morph-focusable flex h-9 w-full items-center gap-3 rounded-control px-2 text-left text-ui hover:bg-hover"
                  >
                    <Favicon src={site.favicon} />
                    <span className="min-w-0 flex-1 truncate text-text-primary">
                      {site.title || hostOf(site.url)}
                    </span>
                    <span className="max-w-[40%] shrink-0 truncate text-meta text-text-secondary">
                      {hostOf(site.url)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
