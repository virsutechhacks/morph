"use client";

import type { TabSnapshot } from "@morph/contracts";
import { Button, Icon, Spinner } from "@morph/design-system";
import { CircleAlert, ShieldX } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { getBridge } from "../../lib/bridge";
import { runCommand, useShell } from "../../lib/store";
import { isCertificateError, tabLabel } from "../../lib/url";
import { useWorkspaces } from "../../lib/workspaces";
import { WorkspaceLayer } from "../workspace/workspace-view";
import { Favicon } from "./favicon";
import { MorphViews } from "./morph-view";
import { NewTabPage } from "./new-tab-page";

/**
 * Rounded website canvas. Its measured rectangle is sent to main, which lays the native
 * WebContentsView over it. The DOM here only shows states where no live page is attached.
 */
export function Canvas({ tab }: { tab: TabSnapshot | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const overlay = useShell((s) => s.overlay);
  const backdrop = useShell((s) => s.backdrop);
  // A workspace replaces the canvas content; main detaches the website view meanwhile.
  const workspace = useWorkspaces((s) => s.view !== null);

  useLayoutEffect(() => {
    const element = ref.current;
    const bridge = getBridge();
    if (!element || !bridge) return;
    let last = "";
    let frame = 0;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = element.getBoundingClientRect();
        const bounds = { x: r.left, y: r.top, width: r.width, height: r.height };
        const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
        if (key === last) return;
        last = key;
        void bridge.view.setBounds(bounds);
      });
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    window.addEventListener("resize", report);
    // The sidebar width animates; follow it frame by frame while it transitions.
    document.addEventListener("transitionrun", report);
    document.addEventListener("transitionend", report);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", report);
      document.removeEventListener("transitionrun", report);
      document.removeEventListener("transitionend", report);
    };
  }, []);

  return (
    <main
      ref={ref}
      aria-label="Website"
      data-testid="canvas"
      className="canvas-frame relative mr-(--morph-canvas-inset) mb-(--morph-canvas-inset) min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      {tab?.viewMode !== "morph" && !workspace && (
        <CanvasContent tab={tab} covered={overlay !== null} backdrop={backdrop} />
      )}
      <MorphViews active={workspace ? null : tab} />
      <WorkspaceLayer />
    </main>
  );
}

function CanvasContent({
  tab,
  covered,
  backdrop,
}: {
  tab: TabSnapshot | null;
  covered: boolean;
  backdrop: string | null;
}) {
  if (!tab) return <NewTabPage tab={null} />;
  switch (tab.lifecycle) {
    case "new":
      return <NewTabPage tab={tab} />;
    case "failed":
      return <FailurePanel tab={tab} />;
    case "crashed":
      return (
        <StatePanel
          icon={<Icon icon={CircleAlert} size={20} />}
          title="This page stopped unexpectedly"
          detail="The page’s process ended. Reloading starts it again; other tabs are not affected."
          url={tab.url}
          action={
            <Button onClick={() => void runCommand({ type: "tab.reload", tabId: tab.id })}>
              Reload
            </Button>
          }
        />
      );
    case "unloaded":
      return (
        <Centered>
          <Spinner className="text-text-secondary-chrome" label="Restoring tab" />
        </Centered>
      );
    default:
      // The native view is attached over this area. While a shell overlay covers the canvas the
      // view is detached: show a still frame of the page, else which page is waiting underneath.
      if (covered && backdrop)
        return (
          // biome-ignore lint/performance/noImgElement: an in-memory data URL in a static export.
          <img
            src={backdrop}
            alt=""
            draggable={false}
            data-testid="canvas-backdrop"
            className="pointer-events-none absolute inset-0 size-full select-none object-cover object-top-left"
          />
        );
      return covered ? (
        <Centered>
          <div className="flex flex-col items-center gap-2 text-text-secondary">
            <Favicon src={tab.favicon} size={20} />
            <span className="max-w-80 truncate text-ui">{tabLabel(tab)}</span>
          </div>
        </Centered>
      ) : null;
  }
}

function FailurePanel({ tab }: { tab: TabSnapshot }) {
  const failure = tab.failure;
  const certificate = failure ? isCertificateError(failure.code) : false;
  return (
    <StatePanel
      testId="load-failure"
      icon={<Icon icon={certificate ? ShieldX : CircleAlert} size={20} />}
      title={certificate ? "This site’s certificate isn’t trusted" : "This page couldn’t load"}
      detail={
        certificate
          ? "The connection couldn’t be verified, so the page was not loaded. MORPH does not bypass certificate errors."
          : "Check the address and your connection, then try again."
      }
      code={failure?.description ?? null}
      url={failure?.url ?? tab.url}
      action={
        <Button
          onClick={() => void runCommand({ type: "tab.reload", tabId: tab.id })}
          variant="primary"
          data-testid="retry-button"
        >
          Try Again
        </Button>
      }
    />
  );
}

function StatePanel({
  icon,
  title,
  detail,
  code,
  url,
  action,
  testId,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  code?: string | null;
  url: string | null;
  action: ReactNode;
  testId?: string;
}) {
  return (
    <Centered>
      <section data-testid={testId} className="flex max-w-md flex-col items-start gap-3 px-8">
        <span className="text-text-secondary">{icon}</span>
        <h1 className="text-heading-sm text-text-primary">{title}</h1>
        <p className="text-ui-lg text-text-secondary">{detail}</p>
        {url ? (
          <p className="max-w-full truncate font-mono text-meta text-text-secondary">{url}</p>
        ) : null}
        {code ? <p className="font-mono text-meta text-text-secondary">{code}</p> : null}
        <div className="pt-1">{action}</div>
      </section>
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full w-full items-center justify-center">{children}</div>;
}
