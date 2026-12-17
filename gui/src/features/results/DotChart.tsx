import { scaleLinear, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { chartWidth, useWidth } from "./hooks";
import { isShare, paddedDomain, withinShare } from "./chartModel";
import { formatTick, tickDecimals, withUnit, type ValueFormat } from "./summaryModel";
import s from "./charts.module.css";
import { AXIS, FRAME, LABEL_GAP, MARK_R, MIN_WIDTH, SWATCH, TICKS } from "./chartMargins";
import { tickText, type ChartNumbers } from "./board/dotScales";

/** How a row's value is marked: a filled dot or an open dot (shape, not colour, carries the meaning). */
export type Mark = "filled" | "hollow";

/** One line of a dot chart: a value, optionally an interval round it and a median tick. */
export interface DotRow {
  key: string;
  label: string;
  /** A second, smaller line under the label (the pair of conditions). */
  sub?: string;
  /** The condition colour; none draws in the text colour (rows that are measures, not conditions). */
  series?: number;
  /** The condition's colour as the board draws it (its ramp step in an ordered series), used instead of `series`. */
  color?: string;
  value: number | null;
  low?: number | null;
  high?: number | null;
  /** The interval was cut at the measure's floor (a share below 0): its low end carries a cap there. */
  lowClipped?: boolean;
  median?: number | null;
  mark?: Mark;
  /** Words at the right of the row; shown in the plot instead when the row has no value. */
  note?: string;
}

interface DotAxis {
  title: string;
  format: ValueFormat;
  /** Fixed ends (Cliff's δ: −1 to 1); else from the values. */
  domain?: [number, number];
  /** A vertical line at "no difference" (0 for δ, 1 for a fold change). */
  reference?: number;
  /** The board's notation of a chart of values ("368 k", `chartNumbers`), its ticks written in it. */
  numbers?: ChartNumbers;
}

/** A shaded stretch of the axis (Cliff's δ size zones). */
export interface Zone {
  from: number;
  to: number;
  opacity: number;
}

const M = FRAME;
const CHAR_W = 6.4;
const NOTE_W = 260;
/** A row's label inset from the chart's left (px); a second line's drop below the row's centre, the first's rise above it (each extra line of a note's too); a median tick's half-height; a row with a three-line note. */
const ROW = { inset: 8, subDrop: 8, labelRise: 6, medianHalf: 7, tall: 44 } as const;
/** The width of one character of a row's note (its small text), for fitting it. */
const NOTE_CHAR_W = 5.6;
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/**
 * The dot chart's layout, named (r10 hardcoded H3): room past the longest label, the narrowest label column, the
 * chart width from which notes show beside the rows, the narrowest note column as a share of `NOTE_W`, the gap
 * before a note, a row's height with one line and with a second line (or a sub line), and a clipped interval's cap.
 */
const DOT_CHART = { labelPad: 16, labelMin: 80, notesFrom: 600, noteMinShare: 0.6, noteGap: 14, rowH: 26, rowH2: 34, capHalf: 5 } as const;

/** The most lines a row's note takes. */
const NOTE_LINES = 3;

/** Where a note may break: after a comma, a semicolon or a colon. */
function breakAt(text: string, n: number): number {
  return Math.max(...[", ", "; ", ": "].map((b) => text.lastIndexOf(b, n - 1)));
}

/**
 * A row's note in at most three lines of `n` characters, broken after a comma or semicolon, so the statistic at its
 * end ("q = 0.012", "95% CI −0.004 to 0.011") is read whole, never cut; only a last line still too long is cut.
 */
export function noteLines(note: string, n: number): string[] {
  const lines: string[] = [];
  let rest = note;
  while (rest.length > n && lines.length < NOTE_LINES - 1) {
    const at = breakAt(rest, n);
    if (at <= 0) break;
    lines.push(rest.slice(0, at + 1));
    rest = rest.slice(at + 2);
  }
  return [...lines, cut(rest, n)];
}

/** The widest a row label's column may be on a narrow chart, and its share of a wide one. */
const LABEL_MAX = { px: 220, share: 0.4 } as const;

/** The row labels' column: as wide as the longest label needs, from 80 px up to 220 px, or 40% of a wide chart. */
export function labelWidth(labels: readonly string[], w: number): number {
  const need = Math.max(0, ...labels.map((l) => l.length)) * CHAR_W + DOT_CHART.labelPad;
  return Math.min(Math.max(LABEL_MAX.px, w * LABEL_MAX.share), Math.max(DOT_CHART.labelMin, need));
}

/**
 * The value axis over the plot's width: fixed, or padded round every value, interval end and reference. A share's, whose means
 * are all shares, ends at 100 % though a mean ± SEM runs past it: the interval is drawn to the axis's end (design r1 L5).
 */
function valueScale(rows: readonly DotRow[], axis: DotAxis, x0: number, x1: number): ScaleLinear<number, number> {
  const finite = (vs: readonly (number | null | undefined)[]) => vs.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const all = finite(rows.flatMap((r) => [r.value, r.low, r.high, r.median]));
  const padded = paddedDomain(axis.reference === undefined ? all : [...all, axis.reference]);
  const means = finite(rows.flatMap((r) => [r.value, r.median]));
  const share = axis.format === "percent" && axis.domain === undefined && isShare(means);
  return scaleLinear()
    .domain(axis.domain ?? (share ? withinShare(padded, means) : padded))
    .range([x0, x1])
    .clamp(share);
}

/**
 * Values as dots on one horizontal axis, a row each: an interval as a line through the
 * dot, a median as a tick, a reference line and shaded zones when given. Used for
 * effect sizes, bootstrap intervals, condition means ± spread, test statistics and
 * samples needed.
 */
export function DotChart({ rows, axis, zones = [], ariaLabel }: { rows: DotRow[]; axis: DotAxis; zones?: Zone[]; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = chartWidth(width, MIN_WIDTH.dots);
  const notes = w >= DOT_CHART.notesFrom && rows.some((r) => r.note);
  // the notes' column as wide as its longest note needs, up to a third of the chart; a longer note wraps (`noteLines`)
  const longest = Math.max(0, ...rows.map((r) => (r.value === null ? 0 : (r.note ?? "").length)));
  const noteW = notes ? Math.max(NOTE_W * DOT_CHART.noteMinShare, Math.min(longest * NOTE_CHAR_W + DOT_CHART.noteGap, Math.max(NOTE_W, w / 3))) : 0;
  const left = labelWidth(rows.flatMap((r) => [r.label, r.sub ?? ""]), w - noteW);
  const noteChars = Math.floor((noteW - DOT_CHART.noteGap) / NOTE_CHAR_W);
  const lineCount = notes ? Math.max(1, ...rows.map((r) => (r.value === null ? 1 : noteLines(r.note ?? "", noteChars).length))) : 1;
  const rowH = lineCount > 2 ? ROW.tall : rows.some((r) => r.sub) || lineCount > 1 ? DOT_CHART.rowH2 : DOT_CHART.rowH;
  const right = w - M.right - noteW;
  const h = M.top + rows.length * rowH + M.bottom;
  const x = valueScale(rows, axis, left, right);
  const ticks = x.ticks(TICKS.value);
  const decimals = tickDecimals(ticks, (axis.format === "percent" ? 100 : 1) / (axis.numbers?.div ?? 1));
  const maxChars = Math.floor((left - 12) / CHAR_W);
  return (
    <div ref={ref} className={s.plot}>
      <svg width={w} height={h} role="img" aria-label={ariaLabel}>
        {zones.map((z) => (
          <rect key={`${z.from}-${z.to}`} className={s.zone} x={x(z.from)} width={Math.max(0, x(z.to) - x(z.from))} y={M.top} height={h - M.top - M.bottom} style={{ fillOpacity: z.opacity }} />
        ))}
        {ticks.map((t) => (
          <g key={t}>
            <line className={s.grid} x1={x(t)} x2={x(t)} y1={M.top} y2={h - M.bottom} />
            <text className={s.tick} x={x(t)} y={h - M.bottom + AXIS.xLabelDrop} textAnchor="middle">
              {axis.numbers ? tickText(t, axis.format, decimals, axis.numbers) : formatTick(t, axis.format, decimals)}
            </text>
          </g>
        ))}
        {axis.reference !== undefined && <line className={s.reference} x1={x(axis.reference)} x2={x(axis.reference)} y1={M.top} y2={h - M.bottom} />}
        <line className={s.axis} x1={left} x2={right} y1={h - M.bottom} y2={h - M.bottom} />
        <text className={s.axisLabel} x={(left + right) / 2} y={h - AXIS.titleInset} textAnchor="middle">
          {withUnit(axis.title, axis.format)}
        </text>
        {rows.map((r, i) => (
          <DotLine key={r.key} row={r} y={M.top + i * rowH + rowH / 2} x={x} maxChars={maxChars} noteX={notes ? right + DOT_CHART.noteGap : null} noteChars={noteChars} />
        ))}
      </svg>
    </div>
  );
}

function DotLine({ row: r, y, x, maxChars, noteX, noteChars }: { row: DotRow; y: number; x: ScaleLinear<number, number>; maxChars: number; noteX: number | null; noteChars: number }) {
  const lines = r.note ? noteLines(r.note, noteChars) : [];
  const color = r.color || (r.series === undefined ? "var(--ink)" : seriesVar(r.series));
  const [x0] = x.range() as [number, number];
  const labelY = r.sub ? y - ROW.labelRise : y;
  return (
    <g>
      <title>{[r.label, r.sub, r.note].filter(Boolean).join(", ")}</title>
      <text className={s.rowLabel} x={ROW.inset} y={labelY} dy="0.32em">
        {cut(r.label, maxChars)}
      </text>
      {r.sub && (
        <text className={s.rowSub} x={ROW.inset} y={y + ROW.subDrop} dy="0.32em">
          {cut(r.sub, maxChars + 4)}
        </text>
      )}
      {r.value === null ? (
        <text className={s.rowNote} x={x0 + LABEL_GAP} y={y} dy="0.32em">
          {r.note ?? "no value"}
        </text>
      ) : (
        <>
          {r.low != null && r.high != null && <line className={s.whisker} x1={x(r.low)} x2={x(r.high)} y1={y} y2={y} style={{ stroke: color }} />}
          {r.low != null && r.lowClipped && <line className={s.whisker} x1={x(r.low)} x2={x(r.low)} y1={y - DOT_CHART.capHalf} y2={y + DOT_CHART.capHalf} style={{ stroke: color }} />}
          {r.median != null && <line className={s.median} x1={x(r.median)} x2={x(r.median)} y1={y - ROW.medianHalf} y2={y + ROW.medianHalf} />}
          <Marker mark={r.mark ?? "filled"} cx={x(r.value)} cy={y} color={color} />
        </>
      )}
      {noteX !== null && r.note && r.value !== null && (
        <text className={s.rowNote} x={noteX} y={y - (lines.length - 1) * ROW.labelRise}>
          {lines.map((l, i) => (
            <tspan key={i} x={noteX} dy={i === 0 ? "0.32em" : "1.15em"}>
              {i < lines.length - 1 ? `${l} ` : l}
            </tspan>
          ))}
        </text>
      )}
    </g>
  );
}

/** One mark; also drawn in the keys beside the charts. */
function Marker({ mark, cx, cy, color }: { mark: Mark; cx: number; cy: number; color: string }) {
  if (mark === "hollow") return <circle className={s.open} cx={cx} cy={cy} r={MARK_R.dot} style={{ stroke: color }} />;
  return <circle className={s.dot} cx={cx} cy={cy} r={MARK_R.dot} style={{ fill: color }} />;
}

const KEY = SWATCH.mark;

/** A key entry: a mark (or a line for an interval, a tick for a median) and its words. */
export function KeyItem({ mark, children }: { mark: Mark | "interval" | "median"; children: string }) {
  return (
    <li>
      <svg width={KEY.w} height={KEY.h} aria-hidden="true">
        {mark === "interval" ? (
          <line className={s.whisker} x1={1} x2={KEY.w - 1} y1={KEY.h / 2} y2={KEY.h / 2} style={{ stroke: "var(--ink-2)" }} />
        ) : mark === "median" ? (
          <line className={s.median} x1={KEY.w / 2} x2={KEY.w / 2} y1={1} y2={KEY.h - 1} />
        ) : (
          <Marker mark={mark} cx={KEY.w / 2} cy={KEY.h / 2} color="var(--ink-2)" />
        )}
      </svg>
      {children}
    </li>
  );
}
