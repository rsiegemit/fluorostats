// The marks every journal dot chart draws, in columns or in rows: a sample's dot (one tab
// stop per chart, the arrows moving between samples) and the key for a hollow dot.

import { SeriesMark } from "../SeriesMark";
import type { MetricSpec, StripPoint } from "../summaryModel";
import type { Tip } from "./DotTip";
import { JOURNAL } from "./dotScales";
import { DOT_R } from "./meanLabels";
import { sampleName, valueWithUnit } from "./words";
import s from "./JournalDots.module.css";

const R = DOT_R;
/** The key's words: right of its hollow dot by a dot's width and the key's gap. */
const KEY_TEXT = 2 * R + JOURNAL.keyGap;

/** Where a chart's single tab stop is among its samples, and how the arrows move it. */
export interface Roving {
  start: number;
  focus: number;
  move: (to: number) => void;
}

interface DotProps {
  p: StripPoint;
  x: number;
  y: number;
  color: string;
  /** The condition's series: its shape past the twelve colours. */
  series: number;
  group: string;
  /** The condition's mean and count, for the tooltip. */
  summary: string;
  metric: MetricSpec;
  pointer: boolean;
  onTip: (t: Tip | null) => void;
  /** Its place among the chart's samples, for the chart's one tab stop. */
  index: number;
  roving: Roving;
}

/** Where a key moves the chart's tab stop from sample `i` (null: not a moving key). */
function moveTo(key: string, i: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return i + 1;
  if (key === "ArrowLeft" || key === "ArrowUp") return i - 1;
  if (key === "Home") return 0;
  if (key === "End") return Number.MAX_SAFE_INTEGER;
  return null;
}

/** A sample: filled, or open for an extra field; on screen a target that opens its tooltip, one tab stop per chart. */
export function Dot({ p, x, y, color, series, group, summary, metric, pointer, onTip, index, roving }: DotProps) {
  const tip = (pinned: boolean) => onTip({ x, y, group, summary, point: p, pinned });
  return (
    <g>
      <SeriesMark series={series} className={p.aux ? s.dotAux : s.dot} cx={x} cy={y} r={R} style={p.aux ? { stroke: color } : { fill: color }} />
      {pointer && (
        <circle
          className={s.hit}
          cx={x}
          cy={y}
          r={JOURNAL.hit}
          role="button"
          tabIndex={index === roving.focus ? 0 : -1}
          data-dot={index}
          aria-label={`${sampleName(p.label, group)}, ${group}${p.aux ? ", extra field, not counted" : ""}: ${valueWithUnit(p.value, metric)}`}
          onMouseEnter={() => tip(false)}
          onFocus={() => tip(false)}
          onClick={() => tip(true)}
          onKeyDown={(e) => {
            const to = moveTo(e.key, index);
            if (to !== null) {
              e.preventDefault();
              roving.move(to);
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              tip(true);
            }
          }}
          data-export="skip"
        />
      )}
    </g>
  );
}

/** The key under an exported figure that draws extra fields: what a hollow dot is, in a few words (its caption says the rest). */
export function Key({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle className={s.keyDot} cx={x + R} cy={y - R + 1} r={R - 0.5} />
      <text className={s.key} x={x + KEY_TEXT} y={y}>
        extra field: drawn, not in the means or tests
      </text>
    </g>
  );
}
