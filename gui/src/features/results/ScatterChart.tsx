import type { ReactNode } from "react";
import { scaleLinear } from "d3-scale";
import { symbol, symbolsFill } from "d3-shape";
import { seriesVar } from "@/lib/color";
import { useWidth } from "./hooks";
import { ChartFrame } from "./ChartFrame";
import { formatValue } from "./StripPlot";
import { paddedDomain, type ScatterGroup } from "./chartModel";
import { formatTick, tickDecimals, type MetricSpec } from "./summaryModel";
import s from "./charts.module.css";

const H = 300;
const M = { top: 12, right: 16, bottom: 44, left: 64 };
/** Rows listed in the data table at most (the chart draws every one). */
const TABLE_ROWS = 1000;

type Axis = Pick<MetricSpec, "label" | "unit" | "format">;

/** Each group's marker shape (circle, cross, diamond, square, star, triangle, wye), by index: shape and colour both name the group. */
export const shapePath = (series: number, size = 64) => symbol(symbolsFill[series % symbolsFill.length]!, size)() ?? "";

const axisTitle = (a: Axis) => (a.format === "percent" ? `${a.label} (%)` : a.unit && a.format === "number" ? `${a.label} (${a.unit})` : a.label);

/** One measure against another, a point per row, coloured and shaped by group. */
export function ScatterChart({ groups, x, y, title, help, things = "samples", controls }: { groups: ScatterGroup[]; x: Axis; y: Axis; title: string; help?: string; things?: string; controls?: ReactNode }) {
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
          <svg width={14} height={14} aria-hidden="true">
            <path className={s.symbol} transform="translate(7 7)" d={shapePath(g.series, 60)} style={{ fill: seriesVar(g.series) }} />
          </svg>
          {g.name}
          <span className={s.legendN}>n = {g.points.length}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <ChartFrame title={title} help={help} data={data} legend={legend} controls={controls}>
      {points.length === 0 ? (
        <p className={s.noData}>No row has a value for both measures.</p>
      ) : (
        <ScatterPlot groups={groups} x={x} y={y} label={`${axisTitle(y)} against ${axisTitle(x)}, one point per ${things.replace(/s$/, "")}. ${groups.map((g) => `${g.name}: ${g.points.length} ${things}`).join("; ")}`} />
      )}
    </ChartFrame>
  );
}

function ScatterPlot({ groups, x: xa, y: ya, label }: { groups: ScatterGroup[]; x: Axis; y: Axis; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = Math.max(width, 300);
  const points = groups.flatMap((g) => g.points);
  const x = scaleLinear().domain(paddedDomain(points.map((p) => p.x))).range([M.left, w - M.right]);
  const y = scaleLinear().domain(paddedDomain(points.map((p) => p.y))).range([H - M.bottom, M.top]);
  const [xt, yt] = [x.ticks(6), y.ticks(5)];
  const [xd, yd] = [tickDecimals(xt, xa.format === "percent" ? 100 : 1), tickDecimals(yt, ya.format === "percent" ? 100 : 1)];
  return (
    <div ref={ref} className={s.plot}>
      <svg width={w} height={H} role="img" aria-label={label}>
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line className={s.grid} x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} />
            <text className={s.tick} x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
              {formatTick(t, ya.format, yd)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line className={s.grid} x1={x(t)} x2={x(t)} y1={M.top} y2={H - M.bottom} />
            <text className={s.tick} x={x(t)} y={H - M.bottom + 16} textAnchor="middle">
              {formatTick(t, xa.format, xd)}
            </text>
          </g>
        ))}
        <text className={s.axisLabel} x={(M.left + w - M.right) / 2} y={H - 6} textAnchor="middle">
          {axisTitle(xa)}
        </text>
        <text className={s.axisLabel} transform={`translate(14 ${(M.top + H - M.bottom) / 2}) rotate(-90)`} textAnchor="middle">
          {axisTitle(ya)}
        </text>
        {groups.map((g) => (
          <g key={g.name} style={{ fill: seriesVar(g.series) }}>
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
