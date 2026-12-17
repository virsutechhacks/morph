import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "../cn.js";

export const buttonVariants = cva(
  "morph-focusable inline-flex items-center justify-center gap-2 rounded-control font-medium select-none transition-colors duration-(--morph-duration-press) ease-standard disabled:pointer-events-none disabled:text-disabled-foreground",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-foreground hover:opacity-90 disabled:bg-hover",
        secondary: "border border-border bg-elevated text-text-primary hover:bg-hover",
        ghost: "text-text-primary hover:bg-hover",
      },
      size: {
        sm: "h-7 px-2 text-meta-strong",
        md: "h-8 px-3 text-ui-strong",
        icon: "size-8 p-0",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      type={asChild ? undefined : (type ?? "button")}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
