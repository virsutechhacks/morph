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
  const ring = cn(
    "morph-spin inline-block shrink-0 rounded-full border-[1.5px] border-current border-r-transparent opacity-70",
    className,
  );
  const style = { width: size, height: size };
  return label ? (
    <span role="status" aria-label={label} className={ring} style={style} />
  ) : (
    <span aria-hidden="true" className={ring} style={style} />
  );
}
