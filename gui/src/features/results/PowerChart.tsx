import { scaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { fmtPercent } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import { useWidth } from "./hooks";
import type { PowerSeries } from "./commandModel";
import s from "./charts.module.css";

const H = 240;
const M = { top: 12, right: 16, bottom: 40, left: 52 };

/** A power curve's name: the measure in words, and the pair when several pairs were planned. */
export const seriesName = (sr: PowerSeries, pairs: boolean) => `${metricInfo(sr.metric).label}${pairs ? ` (${sr.pair})` : ""}`;

/** Power against samples per group, one line per measure, with the target power dashed. */
export function PowerChart({ series, target }: { series: PowerSeries[]; target: number | null }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const ns = series.flatMap((sr) => sr.points.map((p) => p.n));
  const pairs = new Set(series.map((sr) => sr.pair)).size > 1;
  const x = scaleLinear()
    .domain([Math.min(...ns), Math.max(...ns)])
    .range([M.left, Math.max(M.left + 1, width - M.right)]);
  const y = scaleLinear().domain([0, 1]).range([H - M.bottom, M.top]);
  const xTicks = [...new Set(ns)].sort((a, b) => a - b);
  const label = `Power against samples per group for ${series.length} measure${series.length === 1 ? "" : "s"}`;
  return (
    <figure className={s.card}>
      <figcaption className={s.caption}>
        <span className={s.chartTitle}>Chance of detecting the pilot's difference</span>
        <span className={s.help}>Each line is a measure; the dashed line is the target power.</span>
      </figcaption>
      <div ref={ref} className={s.plot}>
        {width > 0 && ns.length > 0 && (
          <svg width={width} height={H} role="img" aria-label={label}>
            {y.ticks(5).map((t) => (
              <g key={t}>
                <line className={s.grid} x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} />
                <text className={s.tick} x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end">
                  {fmtPercent(t, 0)}
                </text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={t} className={s.tick} x={x(t)} y={H - M.bottom + 16} textAnchor="middle">
                {t}
              </text>
            ))}
            <text className={s.axisLabel} x={(M.left + width - M.right) / 2} y={H - 6} textAnchor="middle">
              Samples per group
            </text>
            {target !== null && <line className={s.axis} x1={M.left} x2={width - M.right} y1={y(target)} y2={y(target)} strokeDasharray="4 4" />}
            {series.map((sr, i) => (
              <g key={`${sr.metric}-${sr.pair}`} style={{ color: seriesVar(i) }}>
                <polyline className={s.line} style={{ stroke: "currentColor" }} points={sr.points.map((p) => `${x(p.n)},${y(p.power)}`).join(" ")} />
                {sr.points.map((p) => (
                  <circle key={p.n} className={s.end} cx={x(p.n)} cy={y(p.power)} r={3.5} fill="currentColor" />
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>
      <ul className={s.legend} aria-label="Legend">
        {series.map((sr, i) => (
          <li key={`${sr.metric}-${sr.pair}`}>
            <span className={s.key} style={{ background: seriesVar(i) }} aria-hidden="true" />
            {seriesName(sr, pairs)}
          </li>
        ))}
      </ul>
    </figure>
  );
}
