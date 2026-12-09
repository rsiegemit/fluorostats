import clsx from "clsx";
import { ICON_LG, type IconSize } from "./icon";
import s from "./ProgressLine.module.css";

/** A thin brass progress line: determinate with a fraction, a travelling segment without. */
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

/** The top bar's job ring: a determinate brass arc on a pressed track (the one turning thing in the app), at a top-bar icon's size. */
export function ProgressRing({ fraction, size = ICON_LG.size, label }: { fraction: number | null; size?: IconSize; label?: string }) {
  const r = (size - 3) / 2;
  const c = 2 * Math.PI * r;
  const f = fraction === null ? 0.08 : Math.min(1, Math.max(0, fraction));
  const mid = size / 2;
  return (
    <svg
      className={s.ring}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role={label ? "progressbar" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
      aria-valuenow={label && fraction !== null ? Math.round(f * 100) : undefined}
    >
      <circle className={s.ringTrack} cx={mid} cy={mid} r={r} />
      <circle className={s.ringArc} cx={mid} cy={mid} r={r} strokeDasharray={`${f * c} ${c}`} transform={`rotate(-90 ${mid} ${mid})`} />
    </svg>
  );
}
