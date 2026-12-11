import { scaleLinear, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { chartWidth, useWidth } from "./hooks";
import { paddedDomain } from "./chartModel";
import { formatTick, tickDecimals, withUnit, type ValueFormat } from "./summaryModel";
import s from "./charts.module.css";
import { AXIS, FRAME, LABEL_GAP, MARK_R, MIN_WIDTH, SWATCH, TICKS } from "./chartMargins";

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
  value: number | null;
  low?: number | null;
  high?: number | null;
  median?: number | null;
  mark?: Mark;
  /** Words at the right of the row; shown in the plot instead when the row has no value. */
  note?: string;
}

export interface DotAxis {
  title: string;
  format: ValueFormat;
  /** Fixed ends (Cliff's δ: −1 to 1); else from the values. */
  domain?: [number, number];
  /** A vertical line at "no difference" (0 for δ, 1 for a fold change). */
  reference?: number;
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
/** A row's label inset from the chart's left (px); a second line's drop below the row's centre, the first's rise above it (a two-line note's too); a median tick's half-height. */
const ROW = { inset: 8, subDrop: 8, labelRise: 6, medianHalf: 7 } as const;
/** The width of one character of a row's note (its small text), for fitting it. */
const NOTE_CHAR_W = 5.6;
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/**
 * A row's note in at most two lines of `n` characters, broken after a comma, so the statistic at its end
 * ("q = 0.012", "95% CI −0.004 to 0.011") is read whole, never cut; a second line still too long is cut.
 */
export function noteLines(note: string, n: number): string[] {
  if (note.length <= n) return [note];
  const at = note.lastIndexOf(", ", n);
  if (at <= 0) return [cut(note, n)];
  return [note.slice(0, at + 1), cut(note.slice(at + 2), n)];
}

/** The value axis over the plot's width: fixed, or padded round every value, interval end and reference. */
function valueScale(rows: readonly DotRow[], axis: DotAxis, x0: number, x1: number): ScaleLinear<number, number> {
  const all = rows.flatMap((r) => [r.value, r.low, r.high, r.median]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const domain = axis.domain ?? paddedDomain(axis.reference === undefined ? all : [...all, axis.reference]);
  return scaleLinear().domain(domain).range([x0, x1]);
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
  const left = Math.min(220, Math.max(80, Math.max(...rows.map((r) => Math.max(r.label.length, (r.sub ?? "").length))) * CHAR_W + 16));
  const notes = w >= 600 && rows.some((r) => r.note);
  // the notes' column as wide as its longest note needs, up to a third of the chart; a longer note takes two lines
  const longest = Math.max(0, ...rows.map((r) => (r.value === null ? 0 : (r.note ?? "").length)));
  const noteW = notes ? Math.max(NOTE_W * 0.6, Math.min(longest * NOTE_CHAR_W + 14, Math.max(NOTE_W, w / 3))) : 0;
  const noteChars = Math.floor((noteW - 14) / NOTE_CHAR_W);
  const twoLines = notes && rows.some((r) => r.value !== null && noteLines(r.note ?? "", noteChars).length > 1);
  const rowH = rows.some((r) => r.sub) || twoLines ? 34 : 26;
  const right = w - M.right - noteW;
  const h = M.top + rows.length * rowH + M.bottom;
  const x = valueScale(rows, axis, left, right);
  const ticks = x.ticks(TICKS.value);
  const decimals = tickDecimals(ticks, axis.format === "percent" ? 100 : 1);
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
              {formatTick(t, axis.format, decimals)}
            </text>
          </g>
        ))}
        {axis.reference !== undefined && <line className={s.reference} x1={x(axis.reference)} x2={x(axis.reference)} y1={M.top} y2={h - M.bottom} />}
        <line className={s.axis} x1={left} x2={right} y1={h - M.bottom} y2={h - M.bottom} />
        <text className={s.axisLabel} x={(left + right) / 2} y={h - AXIS.titleInset} textAnchor="middle">
          {withUnit(axis.title, axis.format)}
        </text>
        {rows.map((r, i) => (
          <DotLine key={r.key} row={r} y={M.top + i * rowH + rowH / 2} x={x} maxChars={maxChars} noteX={notes ? right + 14 : null} noteChars={noteChars} />
        ))}
      </svg>
    </div>
  );
}

function DotLine({ row: r, y, x, maxChars, noteX, noteChars }: { row: DotRow; y: number; x: ScaleLinear<number, number>; maxChars: number; noteX: number | null; noteChars: number }) {
  const lines = r.note ? noteLines(r.note, noteChars) : [];
  const color = r.series === undefined ? "var(--ink)" : seriesVar(r.series);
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
          {r.median != null && <line className={s.median} x1={x(r.median)} x2={x(r.median)} y1={y - ROW.medianHalf} y2={y + ROW.medianHalf} />}
          <Marker mark={r.mark ?? "filled"} cx={x(r.value)} cy={y} color={color} />
        </>
      )}
      {noteX !== null && r.note && r.value !== null && (
        <text className={s.rowNote} x={noteX} y={lines.length > 1 ? y - ROW.labelRise : y}>
          {lines.map((l, i) => (
            <tspan key={i} x={noteX} dy={i === 0 ? "0.32em" : "1.15em"}>
              {l}
            </tspan>
          ))}
        </text>
      )}
    </g>
  );
}

/** One mark; also drawn in the keys beside the charts. */
export function Marker({ mark, cx, cy, color }: { mark: Mark; cx: number; cy: number; color: string }) {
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
