import { scaleLinear, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { fmtMeasure, fmtNumber, fmtValue } from "@/lib/format";
import { chartWidth, useWidth } from "./hooks";
import { ChartActions } from "./ChartFrame";
import { beyondAxis, binCounts, binEdges, binTarget, histogramCount, type SizeGroup } from "./domainsModel";
import s from "./charts.module.css";
import x from "./extras.module.css";
import { AXIS, GRID, LEGEND, MIN_WIDTH, TICKS, frame } from "./chartMargins";
import { wordCut } from "@/lib/runName";

const ROW_H = 72;
/** In a row (px from its top): the name's and the count's centres, the tallest bar's top; and its baseline's rise from the row's foot. */
const ROW = { nameY: 20, countY: 38, barTop: 6, base: 8 } as const;
// room above the bars for the size threshold's label
const M = frame(150, { top: 5 * GRID });

const median = (vs: readonly number[]) => {
  if (!vs.length) return null;
  const o = [...vs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
};

/** A row's count ticks: 0, the middle and the tallest bar's count, whole numbers, none twice (0 and 1 for a row of single counts). */
export const countTicks = (most: number): number[] => [...new Set([0, Math.round(Math.max(1, most) / 2), Math.max(1, most)])];

const large = (g: SizeGroup, threshold: number | null) => (threshold === null ? null : g.values.filter((v) => v >= threshold).length);

/** What a histogram counts, in words. */
export interface HistogramWords {
  /** The chart's name, e.g. "Structure diameters". */
  title: string;
  /** What each bar counts, plural ("structures"). */
  things: string;
  /** The measure on the axis ("Diameter"). */
  measure: string;
  /** Said when there is nothing to draw. */
  empty: string;
}

const DOMAIN_WORDS: HistogramWords = {
  title: "Structure diameters",
  things: "structures",
  measure: "Diameter",
  empty: "No structure lies fully inside a stack, so there are no sizes to show.",
};

/** One condition's row: its name and counts at the left, its bars on the shared axis. */
function HistogramRow({ g, i, edges, xs, threshold, things }: { g: SizeGroup; i: number; edges: number[]; xs: ScaleLinear<number, number>; threshold: number | null; things: string }) {
  const counts = binCounts(g.values, edges);
  const top = M.top + i * ROW_H;
  const ys = scaleLinear()
    .domain([0, Math.max(1, ...counts)])
    .range([top + ROW_H - ROW.base, top + ROW.barTop]);
  const nLarge = large(g, threshold);
  const most = Math.max(0, ...counts);
  return (
    <g>
      {/* the count axis: each row's own scale, 0, its middle (with a gridline) and its tallest bar's count (design r3 R3-13, r5 R4-7) */}
      <line className={s.axis} x1={M.left} x2={M.left} y1={ys(0)} y2={ys(Math.max(1, most))} />
      {countTicks(most).map((t, k, all) => (
        <g key={t}>
          {k > 0 && k < all.length - 1 && <line className={s.grid} x1={M.left} x2={xs(edges[edges.length - 1]!)} y1={ys(t)} y2={ys(t)} />}
          <text className={s.tick} x={M.left - AXIS.yLabelGap} y={ys(t)} dy="0.32em" textAnchor="end">
            {fmtNumber(t)}
          </text>
        </g>
      ))}
      <circle className={s.swatch} cx={LEGEND.swatchX} cy={top + ROW.nameY} r={LEGEND.r} style={{ fill: seriesVar(g.series) }} />
      <text className={s.category} x={LEGEND.textX} y={top + ROW.nameY} dy="0.32em">
        {wordCut(g.name, 20)}
      </text>
      <text className={s.n} x={LEGEND.textX} y={top + ROW.countY} dy="0.32em">
        {histogramCount(g.values.length, nLarge, things)}
      </text>
      <line className={s.axis} x1={M.left} x2={xs(edges[edges.length - 1]!)} y1={top + ROW_H - ROW.base} y2={top + ROW_H - ROW.base} />
      {counts.map(
        (c, k) =>
          c > 0 && (
            <rect
              key={k}
              className={x.bar}
              x={xs(edges[k]!) + 0.5}
              width={Math.max(1, xs(edges[k + 1]!) - xs(edges[k]!) - 1)}
              y={ys(c)}
              height={ys(0) - ys(c)}
              style={{ fill: seriesVar(g.series) }}
            />
          ),
      )}
    </g>
  );
}

interface SizeHistogramProps {
  groups: SizeGroup[];
  /** Marks the large-structure size (domains), or null. */
  threshold: number | null;
  unit: string;
  words?: HistogramWords;
  /** Where the bins start (0 for sizes, 1 for elongation; null: at the smallest value). */
  start?: number | null;
}

/** One value per structure or object, per condition, as small-multiple histograms on one axis; a large size marked when given. */
export function SizeHistogram({ groups, threshold, unit, words = DOMAIN_WORDS, start = 0 }: SizeHistogramProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = chartWidth(width, MIN_WIDTH.chart);
  // as many bins as the values hold, the axis clipped at the 99th percentile so a few giants do not squash the rest (r10 cells A-q)
  const edges = binEdges(groups, threshold, binTarget(groups.reduce((n, g) => n + g.values.length, 0)), start, true);
  if (edges.length < 2) return <p className={s.noData}>{words.empty}</p>;
  const beyond = beyondAxis(groups, edges);
  const clipped = beyond ? `${fmtValue(beyond)} ${beyond === 1 ? words.things.replace(/s$/, "") : words.things} beyond ${fmtNumber(edges[edges.length - 1]!)}${unit ? ` ${unit}` : ""} ${beyond === 1 ? "is" : "are"} counted in the last bar.` : "";
  const h = M.top + groups.length * ROW_H + M.bottom;
  const xs = scaleLinear()
    .domain([edges[0]!, edges[edges.length - 1]!])
    .range([M.left, w - M.right]);
  const withUnit = (v: number | null) => (unit ? `${fmtMeasure(v)} ${unit}` : fmtMeasure(v));
  // the median of every object pooled, said so: the board's typical size is the mean of each stack's median (r10 cells C-b)
  const describe = groups.map((g) => `${g.name}: ${g.values.length} ${words.things}, median of all ${words.things} ${withUnit(median(g.values))}`).join("; ");
  return (
    <div ref={ref} className={s.plot} data-chart="">
      <div className={s.toolbar}>
        <ChartActions title={words.title} />
      </div>
      <svg width={w} height={h} role="img" aria-label={`${words.title}. ${describe}${clipped ? `. ${clipped}` : ""}`}>
        {xs.ticks(TICKS.along).map((t) => (
          <g key={t}>
            <line className={s.grid} x1={xs(t)} x2={xs(t)} y1={M.top} y2={h - M.bottom} />
            <text className={s.tick} x={xs(t)} y={h - M.bottom + AXIS.xLabelDrop} textAnchor="middle">
              {fmtNumber(t)}
            </text>
          </g>
        ))}
        {groups.map((g, i) => (
          <HistogramRow key={g.name} g={g} i={i} edges={edges} xs={xs} threshold={threshold} things={words.things} />
        ))}
        {threshold !== null && (
          <g>
            <line className={x.threshold} x1={xs(threshold)} x2={xs(threshold)} y1={M.top - GRID} y2={h - M.bottom} />
            {/* past the middle the label reads leftward from the line, so it never runs off the chart's edge */}
            <text className={s.axisLabel} x={xs(threshold) + (xs(threshold) > (M.left + w - M.right) / 2 ? -GRID : GRID)} y={M.top - AXIS.titleInset} textAnchor={xs(threshold) > (M.left + w - M.right) / 2 ? "end" : "start"}>
              Large: ≥ {fmtNumber(threshold)} {unit}
            </text>
          </g>
        )}
        {/* what the bars count, over the count axis */}
        <text className={s.axisLabel} x={M.left - AXIS.yLabelGap} y={M.top - AXIS.titleInset} textAnchor="end">
          {`${words.things.charAt(0).toUpperCase()}${words.things.slice(1)} per bar`}
        </text>
        <text className={s.axisLabel} x={(M.left + w - M.right) / 2} y={h - AXIS.titleInset} textAnchor="middle">
          {unit ? `${words.measure} (${unit})` : words.measure}
        </text>
      </svg>
      {clipped && (
        <p className={s.clipNote} aria-hidden="true">
          {clipped}
        </p>
      )}
      <SizeTable groups={groups} threshold={threshold} unit={unit} words={words} />
    </div>
  );
}

/** The counts and medians per condition, for screen readers. */
function SizeTable({ groups, threshold, unit, words }: { groups: SizeGroup[]; threshold: number | null; unit: string; words: HistogramWords }) {
  const things = words.things.charAt(0).toUpperCase() + words.things.slice(1);
  return (
    <div className="visually-hidden">
      {/* in a clipped box: a table keeps its own width, so hidden alone it would widen its page (WebKit) */}
      <table>
        <caption>{words.title} per condition</caption>
        <thead>
          <tr>
            <th>Condition</th>
            <th>{things}</th>
            <th>
              Median {words.measure.toLowerCase()} of all {words.things}
              {unit ? ` (${unit})` : ""}
            </th>
            {threshold !== null && <th>Large (≥ {fmtNumber(threshold)} {unit})</th>}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.name}>
              <td>{g.name}</td>
              <td>{fmtValue(g.values.length)}</td>
              <td>{fmtMeasure(median(g.values))}</td>
              {threshold !== null && <td>{fmtValue(large(g, threshold))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
