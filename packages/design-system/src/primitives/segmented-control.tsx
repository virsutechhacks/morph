import { ToggleGroup } from "radix-ui";
import { cn } from "../cn.js";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/** Single-choice segmented control (keyboard: arrow keys move, Space/Enter select). */
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      aria-label={label}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      className={cn("inline-flex rounded-control border border-border bg-window p-0.5", className)}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className="morph-focusable h-7 rounded-[5px] px-3 text-ui text-text-secondary-chrome transition-colors duration-(--morph-duration-press) ease-standard hover:text-text-primary data-[state=on]:bg-canvas data-[state=on]:text-text-primary data-[state=on]:shadow-[0_1px_2px_rgb(0_0_0/0.08)]"
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
