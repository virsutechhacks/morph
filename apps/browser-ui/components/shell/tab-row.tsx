"use client";

import type { TabSnapshot } from "@morph/contracts";
import { cn, Icon } from "@morph/design-system";
import { PanelsTopLeft, X } from "lucide-react";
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

/** One sidebar tab (36 px). Selection, close and menus go to main as explicit commands. */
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
      className={cn(
        "morph-focusable group relative flex h-9 cursor-default select-none items-center gap-2.5 rounded-menu pr-1 pl-2.5 text-ui outline-none transition-colors duration-(--morph-duration-tab-select) ease-standard",
        active
          ? "bg-canvas font-medium text-text-primary shadow-[0_1px_2px_rgb(0_0_0/0.06),0_0_0_1px_var(--morph-border)]"
          : "text-text-primary hover:bg-hover",
      )}
    >
      {dropIndicator ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-focus-ring",
            dropIndicator === "before" ? "-top-px" : "-bottom-px",
          )}
        />
      ) : null}
      <Favicon src={tab.favicon} loading={loading} failed={failed} />
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          tab.lifecycle === "unloaded" && "text-text-secondary-chrome",
        )}
      >
        {label}
      </span>
      {tab.viewMode === "morph" && <Icon icon={PanelsTopLeft} size={16} />}
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Close ${label}`}
        onClick={(event) => {
          event.stopPropagation();
          void runCommand({ type: "tab.close", tabId: tab.id });
        }}
        className={cn(
          "inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] text-text-secondary-chrome hover:bg-selected hover:text-text-primary",
          active
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
        )}
      >
        <Icon icon={X} size={16} />
      </button>
    </div>
  );
}
