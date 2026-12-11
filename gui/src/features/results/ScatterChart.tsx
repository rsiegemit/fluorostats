import { labelWithUnit } from "@/lib/metrics";
import type { ReactNode } from "react";
import { scaleLinear } from "d3-scale";
import { symbol, symbolCircle, symbolDiamond, symbolSquare, symbolTriangle } from "d3-shape";
import { seriesVar } from "@/lib/color";
import { chartWidth, useWidth } from "./hooks";
import { ChartFrame } from "./ChartFrame";
import { formatValue } from "./StripPlot";
import { paddedDomain, type ScatterGroup } from "./chartModel";
import { formatTick, tickDecimals, withUnit, type MetricSpec } from "./summaryModel";
import s from "./charts.module.css";
import { AXIS, GRID, MIN_WIDTH, SWATCH, TICKS, frame } from "./chartMargins";

const H = 300;
const M = frame(64);
/** Rows listed in the data table at most (the chart draws every one). */
const TABLE_ROWS = 1000;

type Axis = Pick<MetricSpec, "label" | "unit" | "format">;

/** A horizontal line across the plot at `y`, named at its right end (a Bland-Altman bias and limits). */
export interface ReferenceLine {
  y: number;
  label: string;
  /** Drawn dashed (a limit) rather than solid (the bias). */
  dashed?: boolean;
}

/** The marker shapes, as the board's (lib/color.ts SHAPES): plain outlines, never a glyph that reads as a sign (r10 huvec A-h). */
const MARKERS = [symbolCircle, symbolSquare, symbolTriangle, symbolDiamond];

/** Each group's marker shape (circle, square, triangle, diamond, in turn), by index: shape and colour both name the group. */
export const shapePath = (series: number, size = 64) => symbol(MARKERS[series % MARKERS.length]!, size)() ?? "";

const axisTitle = (a: Axis) => ((a.format === "number" ? labelWithUnit(a.label, a.unit) : withUnit(a.label, a.format)));

/** One measure against another, a point per row, coloured and shaped by group. */
export function ScatterChart({ groups, x, y, title, help, things = "samples", controls, references = [] }: { groups: ScatterGroup[]; x: Axis; y: Axis; title: string; help?: string; things?: string; controls?: ReactNode; references?: ReferenceLine[] }) {
  const points = groups.flatMap((g) => g.points);
  const data = {
    columns: ["Group", "Row", x.label, y.label],
    rows: groups.flatMap((g) => g.points.map((p) => [g.name, p.label, formatValue(p.x, x.format, x.unit), formatValue(p.y, y.format, y.unit)])).slice(0, TABLE_ROWS),
    note: points.length > TABLE_ROWS ? `The first ${TABLE_ROWS} of ${points.length} rows are listed; the chart draws them all.` : undefined,
  };
  const legend = (
    <ul className={s.keys} aria-label="Legend">
      {groups.map((g) => (
        <li key={g.name}>
          <svg width={SWATCH.box} height={SWATCH.box} aria-hidden="true">
            <path className={s.symbol} transform={`translate(${SWATCH.box / 2} ${SWATCH.box / 2})`} d={shapePath(g.series, 60)} style={{ stroke: seriesVar(g.series) }} />
          </svg>
          {g.name}
          <span className={s.legendN}>
            {g.points.length} {g.points.length === 1 ? things.replace(/s$/, "") : things}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <ChartFrame title={title} help={help} data={data} legend={legend} controls={controls}>
      {points.length === 0 ? (
        <p className={s.noData}>No row has a value for both measures.</p>
      ) : (
        <ScatterPlot groups={groups} x={x} y={y} references={references} label={`${axisTitle(y)} against ${axisTitle(x)}, one point per ${things.replace(/s$/, "")}. ${groups.map((g) => `${g.name}: ${g.points.length} ${things}`).join("; ")}`} />
      )}
    </ChartFrame>
  );
}

function ScatterPlot({ groups, x: xa, y: ya, label, references }: { groups: ScatterGroup[]; x: Axis; y: Axis; label: string; references: ReferenceLine[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = chartWidth(width, MIN_WIDTH.strip); // narrow enough for the inspector
  const points = groups.flatMap((g) => g.points);
  const x = scaleLinear().domain(paddedDomain(points.map((p) => p.x))).range([M.left, w - M.right]);
  const y = scaleLinear().domain(paddedDomain([...points.map((p) => p.y), ...references.map((r) => r.y)])).range([H - M.bottom, M.top]);
  const [xt, yt] = [x.ticks(TICKS.along), y.ticks(TICKS.value)];
  const [xd, yd] = [tickDecimals(xt, xa.format === "percent" ? 100 : 1), tickDecimals(yt, ya.format === "percent" ? 100 : 1)];
  return (
    <div ref={ref} className={s.plot}>
      <svg width={w} height={H} role="img" aria-label={label}>
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line className={s.grid} x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} />
            <text className={s.tick} x={M.left - AXIS.yLabelGap} y={y(t)} dy="0.32em" textAnchor="end">
              {formatTick(t, ya.format, yd)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line className={s.grid} x1={x(t)} x2={x(t)} y1={M.top} y2={H - M.bottom} />
            <text className={s.tick} x={x(t)} y={H - M.bottom + AXIS.xLabelDrop} textAnchor="middle">
              {formatTick(t, xa.format, xd)}
            </text>
          </g>
        ))}
        <text className={s.axisLabel} x={(M.left + w - M.right) / 2} y={H - AXIS.titleInset} textAnchor="middle">
          {axisTitle(xa)}
        </text>
        <text className={s.axisLabel} transform={`translate(${AXIS.yTitleX} ${(M.top + H - M.bottom) / 2}) rotate(-90)`} textAnchor="middle">
          {axisTitle(ya)}
        </text>
        {references.map((r) => (
          <g key={r.label}>
            <line className={s.reference} x1={M.left} x2={w - M.right} y1={y(r.y)} y2={y(r.y)} strokeDasharray={r.dashed ? "4 3" : undefined} />
            <text className={s.tick} x={w - M.right - GRID} y={y(r.y) - GRID} textAnchor="end">
              {r.label}
            </text>
          </g>
        ))}
        {groups.map((g) => (
          <g key={g.name} style={{ stroke: seriesVar(g.series) }}>
            {g.points.map((p, i) => (
              <path key={i} className={s.symbol} transform={`translate(${x(p.x)} ${y(p.y)})`} d={shapePath(g.series)}>
                <title>{`${p.label} (${g.name}): ${formatValue(p.x, xa.format, xa.unit)}, ${formatValue(p.y, ya.format, ya.unit)}`}</title>
              </path>
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
