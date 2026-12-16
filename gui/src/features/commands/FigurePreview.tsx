// A live preview of the figure command's forest plot and effect-size heatmap: drawn here, on
// paper, from the table and the form's settings as they change, the way the command will draw
// the file (figurePreviewModel reads the same columns the same way). The file is the
// command's; this is how it will look before it runs.

import { scaleLinear, scaleLog } from "d3-scale";
import type { Table } from "@/api/types";
import type { SettingValues } from "@/components";
import { metricInfo } from "@/lib/metrics";
import { ellipsis } from "@/features/results/board/labelLayout";
import { forestLog, forestRows, heatmapGrid, type ForestRow, type HeatGrid } from "./figurePreviewModel";
import s from "./FigurePreview.module.css";
import { CI_WORDS } from "@/lib/copy";
import { sig3 } from "@/lib/format";

/** The kinds this preview draws. */
export const PREVIEWED = new Set(["forest", "heatmap"]);

/** In px: the preview's width, one row's height, the label column's share and the axis band. */
const W = 480;
const ROW = 22;
/** A bar's height: most of its row. */
const BAR_H = 0.7 * ROW;
const LABEL_SHARE = 0.36;
const AXIS = 34;
const PAD = 8;
/** A label longer than this many characters is cut in its middle (the whole on hover). */
const LABEL_CHARS = 28;
/** The value from which a heatmap cell's number is written in white, as the command does. */
const DARK_CELL = 0.6;
/** In px: an interval's cap reaches this far above and below its line; a tick value sits this far below the axis. */
const CAP = 4;
const TICK_DY = 14;

const cut = (t: string) => ellipsis(t, LABEL_CHARS);
/** A row's name as the command labels it: a measure by its name, anything else as written. */
const rowName = (t: string) => (metricInfo(t).help ? metricInfo(t).label : t);

/** The forest plot or the heatmap the command will draw, or one line on why there is nothing to draw yet. */
export function FigurePreview({ kind, table, values }: { kind: string; table: Table; values: SettingValues }) {
  if (kind === "forest") {
    const rows = forestRows(table, values);
    if (!rows?.length) return <p className={s.none}>Choose the label, estimate and interval columns to see the plot.</p>;
    return <Forest rows={rows} log={forestLog(values, rows)} reference={typeof values.reference === "number" ? values.reference : 1} title={String(values.value)} />;
  }
  const grid = heatmapGrid(table, values);
  if (!grid?.rows.length) return <p className={s.none}>Choose the rows and value columns to see the heatmap.</p>;
  return <Heatmap grid={grid} title={String(values.value)} />;
}

/** A forest plot as the command draws it: a bar to each estimate with its interval, lowest first from the bottom, and the reference line. */
function Forest({ rows, log, reference, title }: { rows: ForestRow[]; log: boolean; reference: number; title: string }) {
  const left = W * LABEL_SHARE;
  const h = rows.length * ROW + AXIS + PAD;
  const lo = Math.min(...rows.map((r) => r.low), ...(log ? [] : [0]), reference);
  const hi = Math.max(...rows.map((r) => r.high), reference);
  const x = (log ? scaleLog() : scaleLinear()).domain(log ? [lo / 1.2, hi * 1.2] : [lo, hi]).range([left, W - PAD]).nice();
  const base = log ? x.range()[0]! : x(0);
  const y = (i: number) => PAD + (rows.length - 1 - i) * ROW + ROW / 2;
  return (
    <figure className={s.paper}>
      <svg width={W} height={h} viewBox={`0 0 ${W} ${h}`} role="img" aria-label={`Forest plot of ${title}: ${rows.map((r) => `${r.label} ${r.center} (${r.low} to ${r.high})`).join("; ")}`}>
        {rows.map((r, i) => (
          <g key={`${r.label}-${i}`}>
            <text className={s.label} x={left - PAD} y={y(i)} dy="0.32em" textAnchor="end">
              <title>{r.label}</title>
              {cut(r.label)}
            </text>
            <rect className={s.bar} x={Math.min(base, x(r.center))} y={y(i) - BAR_H / 2} width={Math.abs(x(r.center) - base)} height={BAR_H} />
            <line className={s.whisker} x1={x(r.low)} x2={x(r.high)} y1={y(i)} y2={y(i)} />
            <line className={s.whisker} x1={x(r.low)} x2={x(r.low)} y1={y(i) - CAP} y2={y(i) + CAP} />
            <line className={s.whisker} x1={x(r.high)} x2={x(r.high)} y1={y(i) - CAP} y2={y(i) + CAP} />
          </g>
        ))}
        <line className={s.axis} x1={x(reference)} x2={x(reference)} y1={PAD} y2={rows.length * ROW + PAD} />
        <line className={s.axis} x1={left} x2={W - PAD} y1={rows.length * ROW + PAD} y2={rows.length * ROW + PAD} />
        {x.ticks(log ? 3 : 5).map((t) => (
          <text key={t} className={s.tick} x={x(t)} y={rows.length * ROW + PAD + TICK_DY} textAnchor="middle">
            {String(sig3(t))}
          </text>
        ))}
        <text className={s.label} x={(left + W) / 2} y={h - CAP} textAnchor="middle">{`${title} (${CI_WORDS} CI)`}</text>
      </svg>
    </figure>
  );
}

/** An effect-size heatmap as the command draws it: blue below 0, red above, from −1 to +1, each value written, a star on a significant cell. */
function Heatmap({ grid, title }: { grid: HeatGrid; title: string }) {
  const left = W * LABEL_SHARE;
  const cw = Math.max(ROW, (W - left - PAD) / grid.columns.length);
  const h = grid.rows.length * ROW + AXIS + PAD;
  const fill = (v: number) => `color-mix(in srgb, var(${v < 0 ? "--fig-div-neg" : "--fig-div-pos"}) ${Math.round(Math.min(1, Math.abs(v)) * 100)}%, var(--fig-paper))`;
  return (
    <figure className={s.paper}>
      <svg width={left + cw * grid.columns.length + PAD} height={h} role="img" aria-label={`Heatmap of ${title} by ${grid.rows.length} rows and ${grid.columns.length} columns`}>
        {grid.rows.map((row, i) => (
          <g key={row}>
            <text className={s.label} x={left - PAD} y={PAD + i * ROW + ROW / 2} dy="0.32em" textAnchor="end">
              <title>{row}</title>
              {cut(rowName(row))}
            </text>
            {grid.columns.map((col, j) => {
              const v = grid.cells[i]![j]!;
              const [cx, cy] = [left + j * cw, PAD + i * ROW];
              return (
                <g key={col}>
                  <rect className={s.cell} x={cx} y={cy} width={cw} height={ROW} style={v === null ? undefined : { fill: fill(v) }} />
                  {v !== null && (
                    <text className={Math.abs(v) > DARK_CELL ? s.cellLight : s.cellText} x={cx + cw / 2} y={cy + ROW / 2} dy="0.32em" textAnchor="middle">
                      {`${v.toFixed(2)}${grid.marked[i]![j] ? "*" : ""}`}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
        {grid.columns.map((col, j) => (
          <text key={col} className={s.tick} x={left + j * cw + cw / 2} y={PAD + grid.rows.length * ROW + TICK_DY} textAnchor="middle">
            <title>{col}</title>
            {cut(col)}
          </text>
        ))}
      </svg>
    </figure>
  );
}
