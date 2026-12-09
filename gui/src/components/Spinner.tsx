import clsx from "clsx";
import { ICON_LG, type IconSize } from "./icon";
import s from "./Feedback.module.css";

/** Inline busy indicator for buttons and small regions (use Skeleton for content). */
export function Spinner({ size = ICON_LG.size, className }: { size?: IconSize; className?: string }) {
  return (
    <svg className={clsx(s.spinner, className)} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5" />
      <path d="M8 1.5a6.5 6.5 0 0 1 6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Placeholder block shown while content loads. */
export function Skeleton({ width = "100%", height = 12, className }: { width?: number | string; height?: number; className?: string }) {
  return <span className={clsx(s.skeleton, className)} style={{ width, height }} aria-hidden="true" />;
}
