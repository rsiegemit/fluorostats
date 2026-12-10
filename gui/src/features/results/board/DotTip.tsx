import { useEffect } from "react";
import type { MetricSpec, StripPoint } from "../summaryModel";
import { sampleName, valueWithUnit } from "./words";
import s from "./JournalDots.module.css";

export interface Tip {
  x: number;
  y: number;
  group: string;
  /** The condition's mean and count ("Mean 12.0 per mm³, 3 samples"). */
  summary?: string;
  point: StripPoint;
  /** Clicked (stays, and offers Open in Explore) rather than hovered. */
  pinned: boolean;
}

interface Props {
  tip: Tip;
  metric: MetricSpec;
  /** The sample's stack file, when the run recorded it. */
  path?: string;
  onOpen?: (path: string) => void;
  onClose: () => void;
}

/** A sample's tooltip above its dot: the stack, its condition and value, and Open in Explore. */
export function DotTip({ tip, metric, path, onOpen, onClose }: Props) {
  useEffect(() => {
    if (!tip.pinned) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tip.pinned, onClose]);
  const canOpen = !!path && !!onOpen;
  return (
    <div className={s.tip} style={{ left: tip.x, top: tip.y }} role={tip.pinned ? "dialog" : "presentation"} aria-label={tip.pinned ? tip.point.label : undefined}>
      <span>
        <strong>{sampleName(tip.point.label, tip.group)}</strong> · {tip.group}
        {tip.point.aux ? ", extra field" : ""}
      </span>
      <span className={s.tipValue}>{valueWithUnit(tip.point.value, metric)}</span>
      {tip.summary && <span className={s.tipSummary}>{tip.summary}</span>}
      {canOpen && (
        <button type="button" className={s.open} onClick={() => onOpen(path)} tabIndex={tip.pinned ? 0 : -1}>
          Open in Explore
        </button>
      )}
    </div>
  );
}
