import { cn } from "../cn.js";

/** Small indeterminate activity ring sized like an icon (16 px default). */
export function Spinner({
  size = 16,
  className,
  label,
}: {
  size?: 12 | 16;
  className?: string;
  label?: string;
}) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        "morph-spin inline-block shrink-0 rounded-full border-[1.5px] border-current border-r-transparent opacity-70",
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}
