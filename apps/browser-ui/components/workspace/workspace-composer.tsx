"use client";

import { maxWorkspaceSources, type TabSnapshot } from "@morph/contracts";
import { X } from "lucide-react";
import { useMemo, useState } from "react";
import { useShell } from "../../lib/store";
import { tabLabel } from "../../lib/url";
import {
  hostOf,
  sourceIneligibility,
  sourceRef,
  useWorkspaces,
  workspaceCommand,
} from "../../lib/workspaces";
import { Favicon } from "../shell/favicon";

/**
 * Source selection (S04). Listing a tab reads nothing from it: only the tabs checked here are
 * captured, and only after the user confirms the disclosure and starts the workspace.
 */
export function WorkspaceComposer() {
  const snapshot = useShell((s) => s.snapshot);
  const api = useShell((s) => s.api);
  const show = useWorkspaces((s) => s.show);
  const [selected, setSelected] = useState<string[]>([]);
  const [objective, setObjective] = useState("");
  const [title, setTitle] = useState("");
  const [consent, setConsent] = useState(false);
  const [starting, setStarting] = useState(false);
  const tabs = useMemo(
    () => (snapshot?.tabs ?? []).filter((t) => t.lifecycle !== "new"),
    [snapshot],
  );
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const chosen = selected.flatMap((id) => {
    const tab = byId.get(id);
    return tab && !sourceIneligibility(tab) ? [tab] : [];
  });
  const unavailable =
    api?.state !== "ready"
      ? "Morph can't reach its local service right now. Browsing still works."
      : api.health.gatewayCredential !== "configured"
        ? "Morph isn't set up in this build, so it can't compare tabs."
        : api.health.workspacePaused
          ? "Comparing tabs is paused for now."
          : null;
  const toggle = (tab: TabSnapshot) =>
    setSelected((s) =>
      s.includes(tab.id)
        ? s.filter((id) => id !== tab.id)
        : s.length < maxWorkspaceSources
          ? [...s, tab.id]
          : s,
    );
  const ready = !unavailable && !starting && consent && chosen.length > 0 && !!objective.trim();
  const start = async () => {
    if (!ready) return;
    setStarting(true);
    const workspaceId = crypto.randomUUID();
    const name = (title.trim() || objective.trim()).slice(0, 80).trim();
    const ok = await workspaceCommand({
      type: "start",
      workspaceId,
      generationId: crypto.randomUUID(),
      title: name,
      objective: objective.trim(),
      sources: chosen.map(sourceRef),
      consent: true,
    });
    setStarting(false);
    if (ok) show({ kind: "workspace", workspaceId });
  };
  return (
    <div className="mv ws" data-testid="workspace-composer" data-state="compose">
      <header className="mv-head">
        <div className="mv-title">
          <b>New workspace</b>
          <span>Combine up to four tabs around one objective</span>
        </div>
        <button type="button" aria-label="Close workspace composer" onClick={() => show(null)}>
          <X size={16} />
        </button>
      </header>
      <div className="mv-scroll">
        <form
          className="mv-content ws-compose mv-form"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <fieldset>
            <legend>
              Sources{" "}
              <small>
                {chosen.length} of {maxWorkspaceSources} selected
              </small>
            </legend>
            {chosen.length > 0 && (
              <ul className="ws-chips" aria-label="Selected sources">
                {chosen.map((tab, i) => (
                  <li key={tab.id}>
                    <span className="mu-source-index">S{i + 1}</span>
                    <span>{tabLabel(tab)}</span>
                    <button
                      type="button"
                      className="ws-remove"
                      aria-label={`Remove ${tabLabel(tab)}`}
                      onClick={() => toggle(tab)}
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {tabs.length === 0 ? (
              <p className="ws-empty">Open the pages you want to combine, then return here.</p>
            ) : (
              <ul className="ws-tabs">
                {tabs.map((tab) => {
                  const reason = sourceIneligibility(tab);
                  const checked = selected.includes(tab.id) && !reason;
                  const full = !checked && chosen.length >= maxWorkspaceSources;
                  return (
                    <li key={tab.id} data-tab-id={tab.id} data-ineligible={reason ? "" : undefined}>
                      <label>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!!reason || full || starting}
                          onChange={() => toggle(tab)}
                          aria-describedby={`ws-why-${tab.id}`}
                        />
                        <Favicon src={tab.favicon} size={16} />
                        <span className="ws-tab-text">
                          <b>{tabLabel(tab)}</b>
                          <small id={`ws-why-${tab.id}`}>
                            {reason ?? (full ? "Four sources selected" : hostOf(tab.url ?? ""))}
                          </small>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>
          <label className="ws-field">
            <span>Objective</span>
            <textarea
              maxLength={1000}
              rows={2}
              value={objective}
              disabled={starting}
              placeholder="Compare how these sources describe the same topic"
              onChange={(e) => setObjective(e.target.value)}
            />
          </label>
          <label className="ws-field">
            <span>Title</span>
            <input
              maxLength={80}
              value={title}
              disabled={starting}
              placeholder={objective.trim().slice(0, 80) || "Workspace title"}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {unavailable ? (
            <p role="status" className="ws-note">
              {unavailable}
            </p>
          ) : (
            <label>
              <input
                type="checkbox"
                checked={consent}
                disabled={starting}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Send this objective and eligible public content from the {chosen.length || ""}{" "}
              selected {chosen.length === 1 ? "tab" : "tabs"} to OpenUI Gateway. Other tabs are not
              read. Free models may use requests for training.
            </label>
          )}
          <div>
            <button type="submit" className="mv-primary" disabled={!ready}>
              Create workspace
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
