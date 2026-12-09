import { scaleLinear, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { fmtPercent } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import { useWidth } from "./hooks";
import { ChartActions } from "./ChartFrame";
import { shapePath } from "./ScatterChart";
import type { PowerSeries } from "./commandModel";
import { dashFor } from "./summaryModel";
import s from "./charts.module.css";

const H = 240;
const M = { top: 12, right: 16, bottom: 40, left: 52 };
const TITLE = "Chance of detecting the pilot's difference";

/** A power curve's name: the measure in words, and the pair when several pairs were planned. */
export const seriesName = (sr: PowerSeries, pairs: boolean) => `${metricInfo(sr.metric).label}${pairs ? ` (${sr.pair})` : ""}`;

/** Power against samples per group, one line per measure (colour, line pattern and marker shape each tell them apart), with the target power dashed. */
export function PowerChart({ series, target }: { series: PowerSeries[]; target: number | null }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const ns = series.flatMap((sr) => sr.points.map((p) => p.n));
  const pairs = new Set(series.map((sr) => sr.pair)).size > 1;
  const x = scaleLinear()
    .domain([Math.min(...ns), Math.max(...ns)])
    .range([M.left, Math.max(M.left + 1, width - M.right)]);
  const y = scaleLinear().domain([0, 1]).range([H - M.bottom, M.top]);
  const label = `Power against samples per group for ${series.length} measure${series.length === 1 ? "" : "s"}`;
  return (
    <figure className={s.card} data-chart="">
      <div className={s.head}>
        <figcaption className={s.caption}>
          <span className={s.chartTitle}>{TITLE}</span>
          <span className={s.help}>Each line is a measure; the dashed grey line is the target power.</span>
        </figcaption>
        <ChartActions title={TITLE} />
      </div>
      <div ref={ref} className={s.plot}>
        {width > 0 && ns.length > 0 && (
          <svg width={width} height={H} role="img" aria-label={label}>
            <PowerAxes x={x} y={y} ns={ns} width={width} />
            {target !== null && <line className={s.axis} x1={M.left} x2={width - M.right} y1={y(target)} y2={y(target)} strokeDasharray="4 4" />}
            {series.map((sr, i) => (
              <g key={`${sr.metric}-${sr.pair}`} style={{ color: seriesVar(i) }}>
                <polyline className={s.line} style={{ stroke: "currentColor" }} strokeDasharray={dashFor(i) || undefined} points={sr.points.map((p) => `${x(p.n)},${y(p.power)}`).join(" ")} />
                {sr.points.map((p) => (
                  <path key={p.n} className={s.end} transform={`translate(${x(p.n)} ${y(p.power)})`} d={shapePath(i, 48)} fill="currentColor" />
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>
      <ul className={s.legend} aria-label="Legend">
        {series.map((sr, i) => (
          <li key={`${sr.metric}-${sr.pair}`}>
            <svg width={26} height={12} aria-hidden="true" style={{ color: seriesVar(i) }}>
              <line x1={1} x2={25} y1={6} y2={6} className={s.line} style={{ stroke: "currentColor" }} strokeDasharray={dashFor(i) || undefined} />
              <path transform="translate(13 6)" d={shapePath(i, 40)} fill="currentColor" />
            </svg>
            {seriesName(sr, pairs)}
          </li>
        ))}
      </ul>
    </figure>
  );
}

function PowerAxes({ x, y, ns, width }: { x: ScaleLinear<number, number>; y: ScaleLinear<number, number>; ns: number[]; width: number }) {
  return (
    <>
      {y.ticks(5).map((t) => (
        <g key={t}>
          <line className={s.grid} x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} />
          <text className={s.tick} x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end">
            {fmtPercent(t, 0)}
          </text>
        </g>
      ))}
      {[...new Set(ns)]
        .sort((a, b) => a - b)
        .map((t) => (
          <text key={t} className={s.tick} x={x(t)} y={H - M.bottom + 16} textAnchor="middle">
            {t}
          </text>
        ))}
      <text className={s.axisLabel} x={(M.left + width - M.right) / 2} y={H - 6} textAnchor="middle">
        Samples per group
      </text>
    </>
  );
}
