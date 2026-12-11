import { scaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { chartWidth, useWidth } from "./hooks";
import { ChartActions } from "./ChartFrame";
import { formatValue } from "./StripPlot";
import { formatTick, tickDecimals, withUnit, type MetricSpec } from "./summaryModel";
import type { PairRow } from "./viabilityModel";
import s from "./charts.module.css";
import x from "./extras.module.css";
import { AXIS, LEGEND, MARK_R, MIN_WIDTH, SWATCH, TICKS, frame } from "./chartMargins";

const ROW = 22;
const M = frame(150);

/** The marks: a filled circle for the first readout, an open diamond for the second (shape, not colour, tells them apart). */
const Circle = ({ cx, cy, color }: { cx: number; cy: number; color: string }) => <circle className={s.dot} cx={cx} cy={cy} r={MARK_R.paired} style={{ fill: color }} />;
const Diamond = ({ cx, cy, color }: { cx: number; cy: number; color: string }) => (
  <path className={x.diamond} d={`M${cx} ${cy - 6}L${cx + 6} ${cy}L${cx} ${cy + 6}L${cx - 6} ${cy}Z`} style={{ stroke: color }} />
);

type Line = { kind: "group"; group: string; series: number } | { kind: "stack"; row: PairRow };

/** Condition headers followed by their stacks, one line each. */
function lines(rows: readonly PairRow[]): Line[] {
  return rows.flatMap((r, i): Line[] => {
    const stack: Line = { kind: "stack", row: r };
    return i === 0 || rows[i - 1]!.group !== r.group ? [{ kind: "group", group: r.group, series: r.series }, stack] : [stack];
  });
}

/** Two readouts of each stack on one axis, joined by a line, grouped by condition. */
export function PairedChart({ rows, a, b, title }: { rows: PairRow[]; a: MetricSpec; b: MetricSpec; title: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = chartWidth(width, MIN_WIDTH.chart);
  const values = rows.flatMap((r) => [r.a, r.b]).filter((v): v is number => v !== null);
  const ls = lines(rows);
  const h = M.top + ls.length * ROW + M.bottom;
  const xs = scaleLinear()
    .domain([0, Math.max(...values, a.format === "percent" ? 0.01 : 1)])
    .range([M.left, w - M.right])
    .nice(TICKS.value);
  const ticks = xs.ticks(TICKS.value);
  const decimals = tickDecimals(ticks, a.format === "percent" ? 100 : 1);
  return (
    <figure className={s.card} data-chart="">
      <div className={s.head}>
        <PairCaption a={a} b={b} title={title} />
        <ChartActions title={title} />
      </div>
      <div ref={ref} className={s.plot}>
        <svg width={w} height={h} role="img" aria-label={`${title}, per sample: ${a.label} and ${b.label}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line className={s.grid} x1={xs(t)} x2={xs(t)} y1={M.top} y2={h - M.bottom} />
              <text className={s.tick} x={xs(t)} y={h - M.bottom + AXIS.xLabelDrop} textAnchor="middle">
                {formatTick(t, a.format, decimals)}
              </text>
            </g>
          ))}
          {ls.map((l, i) => (
            <PairLine key={i} line={l} y={M.top + i * ROW + ROW / 2} xs={xs} />
          ))}
        </svg>
      </div>
      <PairTable rows={rows} a={a} b={b} title={title} />
    </figure>
  );
}

/** The title and the key: a filled circle for the first readout, an open diamond for the second. */
function PairCaption({ a, b, title }: { a: MetricSpec; b: MetricSpec; title: string }) {
  return (
    <figcaption className={s.caption}>
      <span className={s.chartTitle}>{withUnit(title, a.format)}</span>
      {/* each mark kept with its words: the key wraps between its two items, never inside one */}
      <span className={x.pairKey}>
        <span className={x.pairKeyItem}>
          <svg width={SWATCH.dot} height={SWATCH.dot} aria-hidden="true">
            <circle cx={SWATCH.dot / 2} cy={SWATCH.dot / 2} r={MARK_R.paired} className={x.keyMark} />
          </svg>
          {a.label}
        </span>
        <span className={x.pairKeyItem}>
          <svg width={SWATCH.box} height={SWATCH.box} aria-hidden="true">
            <path d="M7 1L13 7L7 13L1 7Z" className={x.keyMarkOpen} />
          </svg>
          {b.label}
        </span>
      </span>
    </figcaption>
  );
}

function PairLine({ line: l, y, xs }: { line: Line; y: number; xs: (v: number) => number }) {
  if (l.kind === "group") {
    return (
      <g>
        <circle className={s.swatch} cx={LEGEND.swatchX} cy={y} r={LEGEND.r} style={{ fill: seriesVar(l.series) }} />
        <text className={s.category} x={LEGEND.textX} y={y} dy="0.32em">
          {l.group.length > 22 ? `${l.group.slice(0, 21)}…` : l.group}
        </text>
      </g>
    );
  }
  const { a, b, stack, series } = l.row;
  const color = seriesVar(series);
  return (
    <g>
      <text className={s.n} x={M.left - AXIS.yLabelGap} y={y} dy="0.32em" textAnchor="end">
        {stack.length > 20 ? `${stack.slice(0, 19)}…` : stack}
      </text>
      {a !== null && b !== null && <line className={x.join} x1={xs(a)} x2={xs(b)} y1={y} y2={y} />}
      {a !== null && <Circle cx={xs(a)} cy={y} color={color} />}
      {b !== null && <Diamond cx={xs(b)} cy={y} color={color} />}
    </g>
  );
}

/** Every stack's two values as a table, for screen readers. */
function PairTable({ rows, a, b, title }: { rows: PairRow[]; a: MetricSpec; b: MetricSpec; title: string }) {
  return (
    <div className="visually-hidden">
      {/* in a clipped box: a table keeps its own width, so hidden alone it would widen its page (WebKit) */}
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>Condition</th>
            <th>Sample</th>
            <th>{a.label}</th>
            <th>{b.label}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.group}-${r.stack}-${i}`}>
              <td>{r.group}</td>
              <td>{r.stack}</td>
              <td>{formatValue(r.a, a.format, a.unit)}</td>
              <td>{formatValue(r.b, b.format, b.unit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
