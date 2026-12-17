import type { LucideIcon } from "lucide-react";
import { type IconSize, iconStrokeWidth } from "./tokens.js";

export interface IconProps {
  icon: LucideIcon;
  size?: IconSize;
  /** Accessible label; omit for decorative icons next to visible text. */
  label?: string;
  className?: string;
}

/** Shared Lucide icon configuration: approved sizes (16/18/20) and stroke. */
export function Icon({ icon: Glyph, size = 16, label, className }: IconProps) {
  return (
    <Glyph
      width={size}
      height={size}
      strokeWidth={iconStrokeWidth}
      className={className}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
      focusable="false"
    />
  );
}
