import { cn, Icon, Spinner } from "@morph/design-system";
import { CircleAlert, Globe } from "lucide-react";

/** Site icon from main's normalized data URL (the trusted UI never loads remote images). */
export function Favicon({
  src,
  loading = false,
  failed = false,
  size = 16,
  className,
}: {
  src: string | null;
  loading?: boolean;
  failed?: boolean;
  size?: 16 | 20;
  className?: string;
}) {
  if (loading) return <Spinner size={16} className={cn("text-text-secondary-chrome", className)} />;
  if (failed)
    return (
      <span className={cn("inline-flex shrink-0 text-warning", className)}>
        <Icon icon={CircleAlert} size={16} />
      </span>
    );
  if (src)
    return (
      // biome-ignore lint/performance/noImgElement: static export; data URL favicons, no optimizer.
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        draggable={false}
        className={cn("favicon shrink-0 rounded-[3px]", className)}
      />
    );
  return (
    <span className={cn("inline-flex shrink-0 text-text-secondary-chrome", className)}>
      <Icon icon={Globe} size={size} />
    </span>
  );
}
