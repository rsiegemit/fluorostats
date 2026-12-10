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
import { AXIS, LABEL_GAP, SWATCH, TICKS, frame } from "./chartMargins";

const H = 240;
const M = frame(52);
const KEY = SWATCH.markedLine;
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
          <span className={s.help}>Each line is a measure; the dashed line is the target power.</span>
        </figcaption>
        <ChartActions title={TITLE} />
      </div>
      <div ref={ref} className={s.plot}>
        {width > 0 && ns.length > 0 && (
          <svg width={width} height={H} role="img" aria-label={label}>
            <PowerAxes x={x} y={y} ns={ns} width={width} />
            {target !== null && <TargetLine y={y(target)} from={M.left} to={width - M.right} target={target} />}
            {series.map((sr, i) => {
              // lines that coincide (two at 100 %) are set a pixel apart, so none hides another
              const dy = (i - (series.length - 1) / 2) * 1.5;
              return (
                <g key={`${sr.metric}-${sr.pair}`} style={{ color: seriesVar(i) }} transform={`translate(0 ${dy})`}>
                  <polyline className={s.line} style={{ stroke: "currentColor" }} strokeDasharray={dashFor(i) || undefined} points={sr.points.map((p) => `${x(p.n)},${y(p.power)}`).join(" ")} />
                  {sr.points.map((p) => (
                    <path key={p.n} className={s.end} transform={`translate(${x(p.n)} ${y(p.power)})`} d={shapePath(i, 48)} fill="currentColor" />
                  ))}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <ul className={s.legend} aria-label="Legend">
        {series.map((sr, i) => (
          <li key={`${sr.metric}-${sr.pair}`}>
            <svg width={KEY.w} height={KEY.h} aria-hidden="true" style={{ color: seriesVar(i) }}>
              <line x1={1} x2={KEY.w - 1} y1={KEY.h / 2} y2={KEY.h / 2} className={s.line} style={{ stroke: "currentColor" }} strokeDasharray={dashFor(i) || undefined} />
              <path transform={`translate(${KEY.w / 2} ${KEY.h / 2})`} d={shapePath(i, 40)} fill="currentColor" />
            </svg>
            {seriesName(sr, pairs)}
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** The target power: a dashed ink line over the grid, named at its right end. */
function TargetLine({ y, from, to, target }: { y: number; from: number; to: number; target: number }) {
  return (
    <g className={s.target}>
      <line x1={from} x2={to} y1={y} y2={y} strokeDasharray="5 4" />
      <text x={to} y={y - LABEL_GAP} textAnchor="end">
        target {fmtPercent(target, 0)}
      </text>
    </g>
  );
}

function PowerAxes({ x, y, ns, width }: { x: ScaleLinear<number, number>; y: ScaleLinear<number, number>; ns: number[]; width: number }) {
  return (
    <>
      {y.ticks(TICKS.value).map((t) => (
        <g key={t}>
          <line className={s.grid} x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} />
          <text className={s.tick} x={M.left - AXIS.yLabelGap} y={y(t)} dy="0.32em" textAnchor="end">
            {fmtPercent(t, 0)}
          </text>
        </g>
      ))}
      {[...new Set(ns)]
        .sort((a, b) => a - b)
        .map((t) => (
          <text key={t} className={s.tick} x={x(t)} y={H - M.bottom + AXIS.xLabelDrop} textAnchor="middle">
            {t}
          </text>
        ))}
      <text className={s.axisLabel} x={(M.left + width - M.right) / 2} y={H - AXIS.titleInset} textAnchor="middle">
        Samples per group
      </text>
    </>
  );
}
