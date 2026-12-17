import type { InputHTMLAttributes, Ref } from "react";
import { cn } from "../cn.js";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function TextField({ className, mono = false, ...props }: TextFieldProps) {
  return (
    <input
      className={cn(
        "morph-focusable h-8 w-full rounded-control border border-border bg-canvas px-3 text-ui text-text-primary placeholder:text-text-secondary disabled:text-disabled-foreground",
        mono && "font-mono",
        className,
      )}
      {...props}
    />
  );
}
