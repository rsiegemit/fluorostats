// The marks every journal dot chart draws, in columns or in rows: a sample's dot (one tab
// stop per chart, the arrows moving between samples) and the key for a hollow dot.

import { SeriesMark } from "../SeriesMark";
import type { MetricSpec, StripGroup, StripPoint } from "../summaryModel";
import type { Tip } from "./DotTip";
import { JOURNAL, censoredText } from "./dotScales";
import { DOT_R } from "./meanLabels";
import { sampleValue } from "./words";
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
          // the whole file name: a screen reader hears what the tooltip shows, never a name cut to what tells it from others (design r3 R3-12)
          aria-label={`${p.label}, ${group}${p.aux ? ", extra field, not counted" : ""}: ${sampleValue(p.value, metric)}`}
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

/** An arrowhead's half width and length, in dot radii. */
const HEAD = { half: 0.9, long: 1.8 } as const;

/**
 * A right-censored sample: its value lies beyond `bound` (its stack's depth), so it is drawn as a line from the
 * bound to the value axis's end (`to`), an arrowhead there, never as a dot at a value it does not have. Along the
 * axis `along` ("x" in rows, "y" in columns); `at` is its place across the axis. With no recorded bound, the head alone.
 */
/** How far a row's censored count sits above its arrow. */
const COUNT_RISE = "-0.4em";
/** How far under a column's arrow start (its bound) its censored count sits (r12 aes N9). */
const COUNT_BELOW = "1.1em";

export function CensoredArrow({ g, bound, from, to, at, along, color, count = 1 }: { g: Pick<StripGroup, "name">; bound: number | null; from: number | null; to: number; at: number; along: "x" | "y"; color: string; count?: number }) {
  // the head points the way the axis grows: right in rows, up in columns (to is above from)
  const dir = along === "x" ? 1 : -1;
  const [h, l] = [HEAD.half * R, HEAD.long * R];
  const head = along === "x" ? `M${to} ${at}l${-l} ${-h}v${2 * h}z` : `M${at} ${to}l${-h} ${l}h${2 * h}z`;
  const start = from === null ? to - dir * l * 2 : from;
  const line = along === "x" ? { x1: start, x2: to - l, y1: at, y2: at } : { x1: at, x2: at, y1: start, y2: to + l };
  return (
    <g className={s.censored} data-censored="" style={{ stroke: color, fill: color }}>
      <title>{count > 1 ? `${count} samples beyond: ${censoredText(g, bound)}` : censoredText(g, bound)}</title>
      <line {...line} />
      <path d={head} />
      {/* several censored samples of one row: one arrow, their count at its start ("6 >"), never a sawtooth of heads (walk-5 L18) */}
      {count > 1 && (
        <text className={s.censoredCount} x={along === "x" ? start : at} y={along === "x" ? at : start} dy={along === "x" ? COUNT_RISE : COUNT_BELOW} textAnchor={along === "x" ? "start" : "middle"} aria-hidden="true">
          {`${count} >`}
        </text>
      )}
    </g>
  );
}

/** What a hollow dot is, in a few words: one wording on the board's header and under a figure (r10 aesthetic 13). */
export const EXTRA_KEY = "extra field, not in the means or tests";

/** The key under an exported figure that draws extra fields: a hollow dot in the ink, a key for every condition's extra
    fields, never one condition's colour (r13 walk-1 L-12), and what it is (its caption says the rest). */
export function Key({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle className={s.keyDot} cx={x + R} cy={y - R + 1} r={R - 0.5} />
      <text className={s.key} x={x + KEY_TEXT} y={y}>
        {EXTRA_KEY}
      </text>
    </g>
  );
}
