"use client";

import { searchEngineLabels } from "@morph/browser-core";
import { type SearchEngine, SIDEBAR_DEFAULT_WIDTH, type ThemePreference } from "@morph/contracts";
import { Button, cn, Dialog, Kbd, SegmentedControl, Switch } from "@morph/design-system";
import type { ReactNode } from "react";
import {
  runCommand,
  type SettingsSection,
  setThemePreference,
  updatePreferences,
  useShell,
} from "../../lib/store";

const SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "search", label: "Search" },
  { id: "sidebar", label: "Sidebar" },
  { id: "privacy", label: "Privacy" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "about", label: "About" },
];

/** Settings for implemented features only. Main validates and persists every change. */
export function SettingsDialog() {
  const overlay = useShell((s) => s.overlay);
  const open = overlay?.kind === "settings";
  const section = overlay?.kind === "settings" ? overlay.section : "general";
  const openOverlay = useShell((s) => s.openOverlay);
  const close = useShell((s) => s.closeOverlay);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title="Settings"
      hideTitle
      className="top-1/2 flex h-[min(520px,calc(100vh-48px))] w-[min(760px,calc(100vw-48px))] -translate-y-1/2 overflow-hidden"
    >
      <nav
        aria-label="Settings sections"
        className="flex w-44 shrink-0 flex-col gap-0.5 border-border border-r bg-window p-2"
      >
        <p className="px-2.5 pt-1 pb-2 text-ui-strong text-text-primary">Settings</p>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-current={s.id === section ? "page" : undefined}
            onClick={() => openOverlay({ kind: "settings", section: s.id })}
            className={cn(
              "morph-focusable flex h-8 items-center rounded-control px-2.5 text-left text-ui transition-colors duration-(--morph-duration-press) ease-standard",
              s.id === section
                ? "bg-selected text-text-primary"
                : "text-text-secondary-chrome hover:bg-hover hover:text-text-primary",
            )}
          >
            {s.label}
          </button>
        ))}
      </nav>
      <div
        className="min-w-0 flex-1 overflow-y-auto bg-elevated px-8 py-6"
        data-testid="settings-content"
      >
        <h2 className="mb-5 text-heading-sm text-text-primary">
          {SECTIONS.find((s) => s.id === section)?.label}
        </h2>
        <Section section={section} />
      </div>
    </Dialog>
  );
}

function Section({ section }: { section: SettingsSection }) {
  const preferences = useShell((s) => s.preferences);
  const theme = useShell((s) => s.theme);
  const snapshot = useShell((s) => s.snapshot);
  const appInfo = useShell((s) => s.appInfo);
  const api = useShell((s) => s.api);
  if (!preferences) return null;
  switch (section) {
    case "general":
      return (
        <Rows>
          <Row
            title="On startup"
            description={
              preferences.startup.restore === "all"
                ? "Reopen every tab from your last session. Tabs load when you select them."
                : "Keep spaces, favorites and pinned tabs; start without your other tabs."
            }
          >
            <SegmentedControl
              label="On startup"
              value={preferences.startup.restore}
              options={[
                { value: "all", label: "All tabs" },
                { value: "organization", label: "Pinned only" },
              ]}
              onChange={(restore) => void updatePreferences({ startup: { restore } })}
            />
          </Row>
        </Rows>
      );
    case "appearance":
      return (
        <Rows>
          <Row title="Theme" description="System follows the macOS appearance setting.">
            <SegmentedControl<ThemePreference>
              label="Theme"
              value={theme?.preference ?? "system"}
              options={[
                { value: "system", label: "System" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
              onChange={(value) => void setThemePreference(value)}
            />
          </Row>
        </Rows>
      );
    case "search":
      return (
        <Rows>
          <Row
            title="Search engine"
            description="Used for searches from the address field, new tab page and command palette."
          >
            <SegmentedControl<SearchEngine>
              label="Search engine"
              value={preferences.search.engine}
              options={(Object.keys(searchEngineLabels) as SearchEngine[]).map((value) => ({
                value,
                label: searchEngineLabels[value].replace(" Search", ""),
              }))}
              onChange={(engine) => void updatePreferences({ search: { engine } })}
            />
          </Row>
        </Rows>
      );
    case "sidebar":
      return (
        <Rows>
          <Row
            title="Hide sidebar"
            description="Also toggled with ⇧⌘L. The sidebar hides automatically in narrow windows."
          >
            <Switch
              checked={preferences.sidebar.collapsed}
              onCheckedChange={(collapsed) => void updatePreferences({ sidebar: { collapsed } })}
            />
          </Row>
          <Row title="Width" description="Drag the sidebar edge to resize between 200 and 340 px.">
            <div className="flex items-center gap-3">
              <span className="font-mono text-meta text-text-secondary-chrome">
                {preferences.sidebar.width} px
              </span>
              <Button
                size="sm"
                disabled={preferences.sidebar.width === SIDEBAR_DEFAULT_WIDTH}
                onClick={() =>
                  void updatePreferences({ sidebar: { width: SIDEBAR_DEFAULT_WIDTH } })
                }
              >
                Reset
              </Button>
            </div>
          </Row>
        </Rows>
      );
    case "privacy":
      return (
        <Rows>
          <Row
            title="Recent sites"
            description="Addresses, titles and site icons of recently visited pages, shown on the new tab page. Stored on this Mac."
          >
            <Button
              size="sm"
              disabled={(snapshot?.recentSites.length ?? 0) === 0}
              onClick={() => void runCommand({ type: "recent.clear" })}
            >
              Clear
            </Button>
          </Row>
          <Note>
            MORPH stores tab addresses, titles and site icons for session restore. Morph keeps
            captured excerpts and generated views in session memory. Closing the tab releases that
            view. Chromium manages cookies and site data.
          </Note>
          <Note>
            With your consent, OpenUI Gateway processes eligible public content and your objective.
            Promotional models may use requests for training. Do not include private information.
          </Note>
          <Note>
            Website requests for the camera, microphone, location, notifications and devices are
            denied. Downloads are not supported in this version.
          </Note>
        </Rows>
      );
    case "shortcuts":
      return (
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2.5 text-ui">
          {SHORTCUTS.map(([label, keys]) => (
            <div key={label} className="contents">
              <dt className="text-text-primary">{label}</dt>
              <dd className="flex justify-end">
                <Kbd>{keys}</Kbd>
              </dd>
            </div>
          ))}
          <p className="col-span-2 pt-3 text-meta text-text-secondary-chrome">
            ⌘K opens the palette when MORPH’s controls have focus; web apps that use ⌘K keep it. ⌘T
            opens the palette from anywhere.
          </p>
        </dl>
      );
    case "about":
      return (
        <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2.5 text-ui" data-testid="about">
          <dt className="text-text-secondary-chrome">Version</dt>
          <dd className="font-mono">{appInfo?.version ?? "-"}</dd>
          <dt className="text-text-secondary-chrome">Chromium</dt>
          <dd className="font-mono">{appInfo?.versions.chromium ?? "-"}</dd>
          <dt className="text-text-secondary-chrome">Electron</dt>
          <dd className="font-mono">{appInfo?.versions.electron ?? "-"}</dd>
          <dt className="text-text-secondary-chrome">Build</dt>
          <dd>{appInfo ? (appInfo.packaged ? "Packaged" : "Development") : "-"}</dd>
          <dt className="text-text-secondary-chrome">Local service</dt>
          <dd data-testid="api-state">{api?.state ?? "-"}</dd>
          <p className="col-span-2 pt-3 text-meta text-text-secondary-chrome">
            Manual Morph sends eligible public excerpts and your objective to OpenUI Gateway with
            your consent. Free models may use requests for training. Auto Morph and workspaces are
            off.
          </p>
        </dl>
      );
  }
}

const SHORTCUTS: [string, string][] = [
  ["Command palette", "⌘K"],
  ["New tab", "⌘T"],
  ["New blank tab", "⇧⌘N"],
  ["Open location", "⌘L"],
  ["Close tab", "⌘W"],
  ["Reopen closed tab", "⇧⌘T"],
  ["Next / previous tab", "⌃⇥ / ⌃⇧⇥"],
  ["Select tab 1–8, last tab", "⌘1–⌘9"],
  ["Back / forward", "⌘[ / ⌘]"],
  ["Reload / stop", "⌘R / ⌘."],
  ["Zoom in / out / actual size", "⌘= / ⌘- / ⌘0"],
  ["Toggle sidebar", "⇧⌘L"],
  ["Settings", "⌘,"],
  ["Move tab up / down (sidebar focus)", "⌥⇧↑ / ⌥⇧↓"],
];

function Rows({ children }: { children: ReactNode }) {
  return <div className="flex flex-col divide-y divide-border">{children}</div>;
}

function Row({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-4 first:pt-0">
      <div className="min-w-0">
        <h3 className="text-ui-strong text-text-primary">{title}</h3>
        <p className="mt-0.5 text-ui text-text-secondary-chrome">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="py-4 text-ui text-text-secondary-chrome">{children}</p>;
}
