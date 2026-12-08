import clsx from "clsx";
import s from "./ProgressLine.module.css";

/** A thin progress line: determinate with a fraction, a travelling segment without. */
export function ProgressLine({
  fraction,
  active = true,
  label,
  className,
}: {
  fraction: number | null;
  active?: boolean;
  label?: string;
  className?: string;
}) {
  const pct = fraction === null ? null : Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <span
      className={clsx(s.track, className)}
      role="progressbar"
      aria-label={label}
      aria-hidden={label ? undefined : true}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct ?? undefined}
    >
      {pct === null ? (
        <span className={clsx(s.indeterminate, !active && s.still)} />
      ) : (
        <span className={s.fill} style={{ width: `${pct}%` }} />
      )}
    </span>
  );
}
