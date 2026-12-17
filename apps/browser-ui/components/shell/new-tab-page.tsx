"use client";

import { resolveNavigationInput, searchEngineLabels } from "@morph/browser-core";
import type { TabSnapshot } from "@morph/contracts";
import { Icon } from "@morph/design-system";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { runCommand, useShell } from "../../lib/store";
import { hostOf } from "../../lib/url";
import { Favicon } from "./favicon";

/** New-tab page: wordmark, search/URL entry, real favorites and real recent sites only. */
export function NewTabPage({ tab }: { tab: TabSnapshot | null }) {
  const snapshot = useShell((s) => s.snapshot);
  const engine = useShell((s) => s.preferences?.search.engine ?? "duckduckgo");
  const overlay = useShell((s) => s.overlay);
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const openTabUrls = new Set((snapshot?.tabs ?? []).map((t) => t.url));
  const recent = (snapshot?.recentSites ?? []).filter((r) => !openTabUrls.has(r.url)).slice(0, 8);
  const favorites = snapshot?.favorites ?? [];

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
      className="flex h-full w-full flex-col items-center overflow-y-auto px-8 pt-[18vh] pb-12"
    >
      <h1 className="select-none font-semibold text-[28px] text-text-primary leading-9 tracking-[0.28em]">
        MORPH
      </h1>
      <form
        className="mt-8 w-full max-w-[560px]"
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) go(value);
        }}
      >
        <label className="flex h-11 items-center gap-3 rounded-menu border border-border bg-elevated px-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)] focus-within:border-focus-ring">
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
          {target?.kind === "rejected"
            ? "MORPH opens web pages only."
            : target?.kind === "url"
              ? `Open ${hostOf(target.url)}`
              : target?.kind === "search"
                ? `Search ${searchEngineLabels[engine]}`
                : ""}
        </p>
      </form>

      <div className="mt-8 grid w-full max-w-[560px] gap-8">
        {favorites.length > 0 ? (
          <section aria-labelledby="ntp-favorites">
            <h2 id="ntp-favorites" className="mb-2 px-1 text-meta-strong text-text-secondary">
              Favorites
            </h2>
            <div className="grid grid-cols-4 gap-2">
              {favorites.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => void runCommand({ type: "favorite.open", favoriteId: f.id })}
                  className="morph-focusable flex flex-col items-center gap-2 rounded-menu px-2 py-3 text-meta text-text-primary hover:bg-hover"
                >
                  <Favicon src={f.favicon} size={20} />
                  <span className="w-full truncate">{f.title || hostOf(f.url)}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <section aria-labelledby="ntp-recent">
          <h2 id="ntp-recent" className="mb-1 px-1 text-meta-strong text-text-secondary">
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
                    <span className="max-w-[40%] shrink-0 truncate font-mono text-meta text-text-secondary">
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
