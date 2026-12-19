"use client";

import { searchEngineLabels } from "@morph/browser-core";
import {
  type CredentialStatus,
  type SearchEngine,
  SIDEBAR_DEFAULT_WIDTH,
  type ThemePreference,
} from "@morph/contracts";
import { Button, cn, Dialog, Kbd, SegmentedControl, Switch } from "@morph/design-system";
import {
  Info,
  Keyboard,
  KeyRound,
  Monitor,
  PanelLeft,
  Search,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { getBridge } from "../../lib/bridge";
import {
  autoMorphCommand,
  runCommand,
  type SettingsSection,
  setThemePreference,
  updatePreferences,
  useShell,
} from "../../lib/store";

const sectionIcons = {
  general: Settings2,
  appearance: Monitor,
  search: Search,
  sidebar: PanelLeft,
  connection: KeyRound,
  privacy: ShieldCheck,
  shortcuts: Keyboard,
  about: Info,
};
const SECTIONS: { id: SettingsSection; label: string }[] = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "search", label: "Search" },
  { id: "sidebar", label: "Sidebar" },
  { id: "connection", label: "API connection" },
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
        className="flex w-48 shrink-0 flex-col gap-1 border-border border-r bg-window p-3"
      >
        <p className="px-2.5 pt-1 pb-2 text-ui-strong text-text-primary">Settings</p>
        {SECTIONS.map((s) => {
          const Glyph = sectionIcons[s.id];
          return (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === section ? "page" : undefined}
              onClick={() => openOverlay({ kind: "settings", section: s.id })}
              className={cn(
                "morph-focusable flex h-9 items-center gap-2.5 rounded-control px-2.5 text-left text-ui transition-colors duration-(--morph-duration-press) ease-standard",
                s.id === section
                  ? "bg-canvas font-medium text-text-primary shadow-xs"
                  : "text-text-secondary-chrome hover:bg-hover hover:text-text-primary",
              )}
            >
              <Glyph size={16} strokeWidth={1.5} aria-hidden />
              {s.label}
            </button>
          );
        })}
      </nav>
      <div
        className="min-w-0 flex-1 overflow-y-auto bg-canvas px-8 py-7"
        data-testid="settings-content"
      >
        <h2 className="mb-6 text-heading-md text-text-primary">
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
          <AutoMorphSettings />
        </Rows>
      );
    case "connection":
      return <ApiConnection />;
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
            Morph and workspaces send eligible public excerpts and your objective to OpenUI Gateway
            with your consent. Auto Morph is off unless you turn it on for chosen sites. Free models
            may use requests for training.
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
        <p className="mt-1 text-ui text-text-secondary-chrome">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="py-4 text-ui text-text-secondary-chrome">{children}</p>;
}

/**
 * Opt-in Auto Morph (AD-47). Turning it on needs an informed acknowledgement; sites are added
 * from Morph View with the objective to use, and can be removed here.
 */
function AutoMorphSettings() {
  const autoMorph = useShell((s) => s.autoMorph);
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const enabled = !!autoMorph?.enabled;
  return (
    <div className="py-4" data-testid="auto-morph-settings">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h3 className="text-ui-strong text-text-primary">
            <label htmlFor="auto-morph-switch">Auto Morph</label>
          </h3>
          <p className="mt-1 text-ui text-text-secondary-chrome">
            {enabled
              ? "On for the sites listed below. Original is always one click away."
              : "Off. Pages open as they are; Morph runs only when you ask."}
          </p>
        </div>
        <Switch
          id="auto-morph-switch"
          checked={enabled || confirming}
          onCheckedChange={(on) => {
            if (on) {
              setConfirming(true);
              setUnderstood(false);
            } else {
              setConfirming(false);
              if (enabled) void autoMorphCommand({ type: "disable" });
            }
          }}
        />
      </div>
      {confirming && !enabled && (
        <div className="mt-3 rounded-card border border-border bg-canvas p-4 text-ui">
          <p className="text-text-primary">
            When a page you allowed finishes loading in the active tab, MORPH sends its eligible
            public content and that site&apos;s objective to OpenUI Gateway without asking again.
          </p>
          <ul className="mt-2 list-disc pl-5 text-text-secondary-chrome">
            <li>
              Only sites you add from Morph View, only HTTPS pages that pass the public-page checks.
            </li>
            <li>Signed-in, private and sensitive pages are never sent.</li>
            <li>
              At most one automatic request per page and three per session. A valid earlier result
              is reused.
            </li>
            <li>Free models may use requests for training.</li>
          </ul>
          <label className="mt-3 flex items-start gap-2 text-text-primary">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
            />
            I understand and want Auto Morph on for the sites I choose.
          </label>
          <div className="mt-3 flex gap-2">
            <Button
              size="sm"
              disabled={!understood}
              onClick={() =>
                void autoMorphCommand({ type: "enable", acknowledged: true }).then(
                  (ok) => ok && setConfirming(false),
                )
              }
            >
              Turn on
            </Button>
            <Button size="sm" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {enabled && (
        <div className="mt-3">
          {autoMorph?.sites.length ? (
            <ul className="flex flex-col divide-y divide-border" aria-label="Auto Morph sites">
              {autoMorph.sites.map((site) => (
                <li key={site.origin} className="flex items-center justify-between gap-4 py-2">
                  <span className="min-w-0">
                    <span className="block font-mono text-meta text-text-primary">
                      {site.origin.replace("https://", "")}
                    </span>
                    <span className="block truncate text-meta text-text-secondary-chrome">
                      {site.objective}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    onClick={() => void autoMorphCommand({ type: "remove", origin: site.origin })}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-meta text-text-secondary-chrome">
              No sites yet. Open a page, choose Morph, and add the site with an objective.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const sourceLabel = {
  "secure-storage": "Your key, from secure storage",
  development: "Development key from apps/api/.env.local",
  none: "No key",
} as const;

/**
 * S05 API connection (AD-09, AD-47). The key is typed into an uncontrolled field, read once on
 * submit, cleared immediately and sent to main. It never enters React or store state, and only
 * status comes back.
 */
function ApiConnection() {
  const api = useShell((s) => s.api);
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void getBridge()
      ?.credential.status()
      .then((result) => result.ok && setStatus(result.value));
  }, []);
  const health = api?.state === "ready" ? api.health : null;
  const unavailable = status?.secureStorage === "unavailable";
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const input = field.current;
    const key = input?.value.trim() ?? "";
    if (input) input.value = "";
    if (!key || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await getBridge()?.credential.set({ key });
    setBusy(false);
    if (result?.ok) {
      setStatus(result.value);
      setNotice("Key saved. It is encrypted on this Mac and is never shown again.");
    } else
      setError(
        result?.error.code === "ipc.invalid_payload"
          ? "That does not look like a Gateway key. Paste the whole key without spaces."
          : (result?.error.message ?? "Desktop unavailable."),
      );
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    const result = await getBridge()?.credential.remove();
    setBusy(false);
    if (result?.ok) {
      setStatus(result.value);
      setNotice("Key removed. Morph and workspaces stay off until you add one.");
    } else setError(result?.error.message ?? "Desktop unavailable.");
  };
  return (
    <div className="flex flex-col gap-4 text-ui" data-testid="api-connection">
      <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2.5">
        <dt className="text-text-secondary-chrome">Status</dt>
        <dd data-testid="credential-state">
          {!health
            ? `Local service ${api?.state ?? "unavailable"}`
            : health.gatewayCredential === "configured"
              ? `Connected · ${sourceLabel[health.credentialSource ?? "secure-storage"]}`
              : "No key configured. Browsing works; Morph and workspaces are off."}
        </dd>
        <dt className="text-text-secondary-chrome">Saved key</dt>
        <dd data-testid="credential-stored">
          {!status ? "-" : status.stored ? "Saved, encrypted with the system keychain" : "None"}
        </dd>
        <dt className="text-text-secondary-chrome">Models</dt>
        <dd className="font-mono text-meta">
          {health ? `${health.models.analysis} · ${health.models.generation}` : "-"}
        </dd>
      </dl>
      {unavailable ? (
        <p role="alert" className="text-warning">
          Secure storage is unavailable on this system, so MORPH will not save a key. It never
          stores keys in plain text. Browsing still works; Morph and workspaces stay off.
        </p>
      ) : (
        <form className="flex flex-col gap-2" onSubmit={(e) => void save(e)}>
          <label htmlFor="gateway-key" className="text-ui-strong text-text-primary">
            {status?.stored ? "Replace your OpenUI Gateway key" : "Add your OpenUI Gateway key"}
          </label>
          <div className="flex gap-2">
            <input
              id="gateway-key"
              ref={field}
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={512}
              placeholder="Paste your key"
              disabled={busy}
              className="morph-focusable h-8 min-w-0 flex-1 rounded-control border border-border bg-canvas px-2.5 font-mono text-meta text-text-primary"
            />
            <Button size="sm" type="submit" disabled={busy}>
              {status?.stored ? "Replace key" : "Save key"}
            </Button>
            {status?.stored && (
              <Button size="sm" type="button" disabled={busy} onClick={() => void remove()}>
                Remove key
              </Button>
            )}
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <p className="text-meta text-text-secondary-chrome">
        The key stays in MORPH&apos;s local service. Pages, generated views and logs never see it.
        MORPH ships without a key and uses free models only. Their requests may be used for
        training.
        {status && !status.packaged
          ? " This development build uses apps/api/.env.local first; a saved key applies when that file has no key."
          : ""}
      </p>
    </div>
  );
}
