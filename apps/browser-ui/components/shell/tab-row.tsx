"use client";

import type { TabSnapshot } from "@morph/contracts";
import { Icon } from "@morph/design-system";
import { Pin, X } from "lucide-react";
import type { DragEvent, KeyboardEvent } from "react";
import { getBridge } from "../../lib/bridge";
import { runCommand } from "../../lib/store";
import { tabLabel } from "../../lib/url";
import { useWorkspaces } from "../../lib/workspaces";
import { Favicon } from "./favicon";

export const TAB_DRAG_TYPE = "application/x-morph-tab";

export interface TabRowProps {
  tab: TabSnapshot;
  active: boolean;
  focusable: boolean;
  dropIndicator: "before" | "after" | null;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onDragOverRow: (event: DragEvent<HTMLDivElement>) => void;
  onDropRow: (event: DragEvent<HTMLDivElement>) => void;
}

/**
 * One sidebar tab (34 px). Selection, close and menus go to main as explicit commands. The
 * trailing area is always reserved, so the title never shifts when Close appears.
 */
export function TabRow({
  tab,
  active,
  focusable,
  dropIndicator,
  onKeyDown,
  onDragOverRow,
  onDropRow,
}: TabRowProps) {
  const label = tabLabel(tab);
  const loading = tab.loading && tab.lifecycle === "loading";
  const failed = tab.lifecycle === "failed" || tab.lifecycle === "crashed";
  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={focusable ? 0 : -1}
      data-tab-id={tab.id}
      data-testid="tab-row"
      title={tab.url ? `${label}\n${tab.url}` : label}
      draggable
      onClick={() => {
        useWorkspaces.getState().show(null);
        void runCommand({ type: "tab.select", tabId: tab.id });
      }}
      onAuxClick={(event) => {
        if (event.button === 1) void runCommand({ type: "tab.close", tabId: tab.id });
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        void getBridge()?.menu.showTab({ tabId: tab.id });
      }}
      onKeyDown={onKeyDown}
      onDragStart={(event) => {
        event.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={onDragOverRow}
      onDrop={onDropRow}
      data-unloaded={tab.lifecycle === "unloaded" || undefined}
      data-pinned={tab.pinned || undefined}
      className="sb-row"
    >
      {dropIndicator ? (
        <span
          aria-hidden
          className="sb-drop"
          style={dropIndicator === "before" ? { top: -1 } : { bottom: -1 }}
        />
      ) : null}
      <Favicon src={tab.favicon} loading={loading} failed={failed} />
      <span className="sb-title">{label}</span>
      {tab.viewMode === "morph" && (
        <span className="sb-morph-dot" title="Showing Morph">
          <span className="sr-only">Showing Morph</span>
        </span>
      )}
      <span className="sb-trail">
        {tab.pinned && (
          <span className="sb-mark" title="Pinned">
            <Icon icon={Pin} size={16} label="Pinned" />
          </span>
        )}
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Close ${label}`}
          onClick={(event) => {
            event.stopPropagation();
            void runCommand({ type: "tab.close", tabId: tab.id });
          }}
          className="sb-close"
        >
          <Icon icon={X} size={16} />
        </button>
      </span>
    </div>
  );
}
