import type { LucideIcon } from "lucide-react";
import { Icon } from "../icon.js";
import type { IconSize } from "../tokens.js";
import { Button, type ButtonProps } from "./button.js";

export interface IconButtonProps extends Omit<ButtonProps, "children" | "size"> {
  icon: LucideIcon;
  /** Required accessible name; icon-only controls must be labelled. */
  label: string;
  iconSize?: IconSize;
}

export function IconButton({
  icon,
  label,
  iconSize = 16,
  variant = "ghost",
  ...props
}: IconButtonProps) {
  return (
    <Button variant={variant} size="icon" aria-label={label} title={label} {...props}>
      <Icon icon={icon} size={iconSize} />
    </Button>
  );
}
