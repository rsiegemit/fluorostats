import { samplesText } from "./board/words";
import { NO_SAMPLE_VALUE } from "./board/words";
import { useState } from "react";
import { scaleBand, scaleLinear, type ScaleBand, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { fmtFold, fmtPercent, fmtValue, MISSING } from "@/lib/format";
import { chartWidth, useWidth } from "./hooks";
import { ChartActions } from "./ChartFrame";
import { extent } from "./chartModel";
import { formatTick, jitter, tickDecimals, withUnit, type MetricSpec, type StripGroup } from "./summaryModel";
import s from "./charts.module.css";
import { AXIS, DOMAIN_PAD, LEGEND, MARK_R, MIN_WIDTH, TICKS, frame } from "./chartMargins";
import { SeriesMark } from "./SeriesMark";

const H = 216;
const M = frame(56);
/** Dot radius (px). */
const R = MARK_R.dot;
/** Under the axis (px): the condition name's and its count's centres; the gap between a name and its swatch. */
const UNDER = { name: 17, count: 33, swatchGap: 5 } as const;

/** A value in its measure's format, in the one style of the board's tables: "51.7 %" beside "44.0 %", "2.90×" beside "2.11×", three significant figures (a count stays whole). */
export function formatValue(v: number | null, format: MetricSpec["format"], unit?: string): string {
  if (v === null) return MISSING;
  if (format === "percent") return fmtPercent(v, 1, true);
  if (format === "fold") return fmtFold(v, 2, true);
  const n = fmtValue(v);
  return unit ? `${n} ${unit}` : n;
}


interface Hover {
  x: number;
  y: number;
  group: string;
  label: string;
  value: number;
  aux: boolean;
}

interface StripScales {
  x: ScaleBand<string>;
  y: ScaleLinear<number, number>;
  ticks: number[];
  decimals: number;
}

/** The value (y) and condition (x) scales for a plot `w` px wide; `all` is every dot's value. */
function stripScales(groups: StripGroup[], all: number[], metric: MetricSpec, w: number): StripScales {
  const [lo, hi] = extent(all);
  const pad = (hi - lo || Math.abs(hi) || 1) * DOMAIN_PAD.strip;
  const y = scaleLinear()
    .domain([lo >= 0 ? Math.max(0, lo - pad) : lo - pad, hi + pad])
    .range([H - M.bottom, M.top])
    .nice(TICKS.value);
  const ticks = y.ticks(TICKS.value);
  const decimals = tickDecimals(ticks, metric.format === "percent" ? 100 : 1);
  const x = scaleBand<string>()
    .domain(groups.map((g) => g.name))
    .range([M.left, w - M.right])
    .paddingInner(0.2)
    .paddingOuter(0.1);
  return { x, y, ticks, decimals };
}

/** One metric across conditions: every sample a dot, the condition mean a short bar. */
export function StripPlot({ metric, groups }: { metric: MetricSpec; groups: StripGroup[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<Hover | null>(null);
  const w = chartWidth(width, MIN_WIDTH.strip);
  const all = groups.flatMap((g) => g.points.map((p) => p.value));

  if (all.length === 0) {
    return (
      <figure className={s.card}>
        <ChartTitle metric={metric} />
        <p className={s.noData}>{NO_SAMPLE_VALUE}</p>
      </figure>
    );
  }

  const { x, y, ticks, decimals } = stripScales(groups, all, metric, w);
  const describe = groups
    .map((g) => `${g.name}: mean ${formatValue(g.mean, metric.format, metric.unit)}, n = ${g.n}`)
    .join("; ");

  return (
    <figure className={s.card} data-chart="">
      <ChartTitle metric={metric} />
      <div ref={ref} className={s.plot} onMouseLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label={`${metric.label}. ${describe}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line className={s.grid} x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} />
              <text className={s.tick} x={M.left - AXIS.yLabelGap} y={y(t)} dy="0.32em" textAnchor="end">
                {formatTick(t, metric.format, decimals)}
              </text>
            </g>
          ))}
          {groups.map((g) => (
            <StripGroupMarks key={g.name} group={g} x={x} y={y} onHover={setHover} />
          ))}
        </svg>
        {hover && <StripTooltip hover={hover} metric={metric} />}
      </div>
      <StripSampleTable groups={groups} metric={metric} />
    </figure>
  );
}

/** One condition's column: the mean bar, a jittered dot per sample, and its labels. */
function StripGroupMarks({
  group: g,
  x,
  y,
  onHover,
}: {
  group: StripGroup;
  x: ScaleBand<string>;
  y: ScaleLinear<number, number>;
  onHover: (hover: Hover) => void;
}) {
  const band = x.bandwidth();
  const maxOffset = Math.max(0, band / 2 - R - 2);
  const cx = (x(g.name) ?? 0) + band / 2;
  const offsets = jitter(
    g.points.map((p) => y(p.value)),
    R,
    maxOffset,
  );
  const spread = Math.max(18, ...offsets.map((o) => Math.abs(o) + R + 6));
  const color = seriesVar(g.series);
  const name = truncate(g.name, band);
  return (
    <g>
      {g.mean !== null && <line className={s.mean} x1={cx - spread} x2={cx + spread} y1={y(g.mean)} y2={y(g.mean)} />}
      {g.points.map((p, i) => {
        const px = cx + (offsets[i] ?? 0);
        const py = y(p.value);
        return (
          <g key={`${p.label}-${i}`}>
            <SeriesMark series={g.series} className={p.aux ? s.dotAux : s.dot} cx={px} cy={py} r={R} style={p.aux ? { stroke: color } : { fill: color }} />
            <circle
              className={s.hit}
              cx={px}
              cy={py}
              r={MARK_R.hit}
              onMouseEnter={() => onHover({ x: px, y: py, group: g.name, label: p.label, value: p.value, aux: p.aux })}
            />
          </g>
        );
      })}
      <SeriesMark series={g.series} className={s.swatch} cx={cx - textHalf(name) - UNDER.swatchGap} cy={H - M.bottom + UNDER.name} r={LEGEND.r} style={{ fill: color }} />
      <text className={s.category} x={cx + UNDER.swatchGap} y={H - M.bottom + UNDER.name} dy="0.32em" textAnchor="middle">
        {name !== g.name && <title>{g.name}</title>}
        {name}
      </text>
      <text className={s.n} x={cx} y={H - M.bottom + UNDER.count} dy="0.32em" textAnchor="middle">
        {nText(g)}
      </text>
    </g>
  );
}

function StripTooltip({ hover, metric }: { hover: Hover; metric: MetricSpec }) {
  return (
    <div className={s.tooltip} style={{ left: hover.x, top: hover.y }} role="presentation">
      <strong>{hover.label}</strong>
      <span>
        {hover.group}
        {hover.aux ? ", extra field" : ""}
      </span>
      <span className={s.tipValue}>{formatValue(hover.value, metric.format, metric.unit)}</span>
    </div>
  );
}

/** Every sample's value as a table, for screen readers. */
function StripSampleTable({ groups, metric }: { groups: StripGroup[]; metric: MetricSpec }) {
  return (
    <div className="visually-hidden">
      {/* in a clipped box: a table keeps its own width, so hidden alone it would widen its page (WebKit) */}
      <table>
        <caption>{metric.label} per sample</caption>
        <thead>
          <tr>
            <th>Condition</th>
            <th>Sample</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {groups.flatMap((g) =>
            g.points.map((p, i) => (
              <tr key={`${g.name}-${i}`}>
                <td>{g.name}</td>
                <td>
                  {p.label}
                  {p.aux ? " (extra field)" : ""}
                </td>
                <td>{formatValue(p.value, metric.format, metric.unit)}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}

function ChartTitle({ metric }: { metric: MetricSpec }) {
  return (
    <div className={s.head}>
      <figcaption className={s.caption}>
        <span className={s.chartTitle}>
          {metric.label}
          {metric.unit && metric.format === "number" && <span className={s.unit}> ({metric.unit})</span>}
          {metric.format !== "number" && <span className={s.unit}>{withUnit("", metric.format)}</span>}
        </span>
        <span className={s.help}>{metric.help}</span>
      </figcaption>
      <ChartActions title={metric.label} />
    </div>
  );
}

function nText(g: StripGroup) {
  const parts = [samplesText(g.n)];
  if (g.nAux) parts.push(`+${g.nAux} extra`);
  if (g.missing) parts.push(`${g.missing} missing`);
  return parts.join(", ");
}

// Rough label metrics for the 12 px UI face (centres the swatch beside the name).
const CHAR_W = 6.6;
const truncate = (text: string, band: number) => {
  const max = Math.max(4, Math.floor((band - 18) / CHAR_W));
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};
const textHalf = (text: string) => (Math.min(text.length, 40) * CHAR_W) / 2;
