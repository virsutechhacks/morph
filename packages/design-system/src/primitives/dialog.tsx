import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../cn.js";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible title; visually hidden when `hideTitle` is set. */
  title: string;
  description?: string;
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
  onOpenAutoFocus?: (event: Event) => void;
}

/** Modal surface (10 px radius, elevated). Callers coordinate native-view layering. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  hideTitle = false,
  className,
  children,
  onOpenAutoFocus,
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="morph-overlay fixed inset-0 z-40 bg-[rgb(0_0_0/0.18)]" />
        <RadixDialog.Content
          {...(onOpenAutoFocus ? { onOpenAutoFocus } : {})}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "morph-dialog fixed left-1/2 z-50 -translate-x-1/2 rounded-dialog border border-border bg-elevated text-text-primary shadow-[0_16px_48px_rgb(0_0_0/0.18)] outline-none",
            className,
          )}
        >
          <RadixDialog.Title className={hideTitle ? "sr-only" : "text-ui-lg font-semibold"}>
            {title}
          </RadixDialog.Title>
          {description ? (
            <RadixDialog.Description className="sr-only">{description}</RadixDialog.Description>
          ) : null}
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
