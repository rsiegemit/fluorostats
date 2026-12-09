import { scaleLinear, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { fmtNumber } from "@/lib/format";
import { useWidth } from "./hooks";
import { binCounts, binEdges, type SizeGroup } from "./domainsModel";
import s from "./charts.module.css";
import x from "./extras.module.css";

const ROW_H = 72;
const M = { top: 18, right: 16, bottom: 34, left: 150 };

const median = (vs: readonly number[]) => {
  if (!vs.length) return null;
  const o = [...vs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
};

const large = (g: SizeGroup, threshold: number | null) => (threshold === null ? null : g.values.filter((v) => v >= threshold).length);

/** One condition's row: its name and counts at the left, its bars on the shared axis. */
function HistogramRow({ g, i, edges, xs, threshold }: { g: SizeGroup; i: number; edges: number[]; xs: ScaleLinear<number, number>; threshold: number | null }) {
  const counts = binCounts(g.values, edges);
  const top = M.top + i * ROW_H;
  const ys = scaleLinear()
    .domain([0, Math.max(1, ...counts)])
    .range([top + ROW_H - 8, top + 6]);
  const nLarge = large(g, threshold);
  return (
    <g>
      <circle className={s.swatch} cx={10} cy={top + 20} r={4} style={{ fill: seriesVar(g.series) }} />
      <text className={s.category} x={20} y={top + 20} dy="0.32em">
        {g.name.length > 20 ? `${g.name.slice(0, 19)}…` : g.name}
      </text>
      <text className={s.n} x={20} y={top + 38} dy="0.32em">
        n = {g.values.length}
        {nLarge !== null ? `, ${nLarge} large` : ""}
      </text>
      <line className={s.axis} x1={M.left} x2={xs(edges[edges.length - 1]!)} y1={top + ROW_H - 8} y2={top + ROW_H - 8} />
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

/** Structure diameters per condition as small-multiple histograms on one axis, the large-structure size marked. */
export function SizeHistogram({ groups, threshold, unit }: { groups: SizeGroup[]; threshold: number | null; unit: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = Math.max(width, 320);
  const edges = binEdges(groups, threshold);
  if (edges.length < 2) return <p className={s.noData}>No structure lies fully inside a stack, so there are no sizes to show.</p>;
  const h = M.top + groups.length * ROW_H + M.bottom;
  const xs = scaleLinear()
    .domain([0, edges[edges.length - 1]!])
    .range([M.left, w - M.right]);
  const describe = groups.map((g) => `${g.name}: ${g.values.length} structures, median ${fmtNumber(median(g.values))} ${unit}`).join("; ");
  return (
    <div ref={ref} className={s.plot}>
      <svg width={w} height={h} role="img" aria-label={`Structure diameters. ${describe}`}>
        {xs.ticks(6).map((t) => (
          <g key={t}>
            <line className={s.grid} x1={xs(t)} x2={xs(t)} y1={M.top} y2={h - M.bottom} />
            <text className={s.tick} x={xs(t)} y={h - M.bottom + 16} textAnchor="middle">
              {fmtNumber(t)}
            </text>
          </g>
        ))}
        {groups.map((g, i) => (
          <HistogramRow key={g.name} g={g} i={i} edges={edges} xs={xs} threshold={threshold} />
        ))}
        {threshold !== null && (
          <g>
            <line className={x.threshold} x1={xs(threshold)} x2={xs(threshold)} y1={M.top - 4} y2={h - M.bottom} />
            <text className={s.axisLabel} x={xs(threshold) + 4} y={M.top - 6}>
              Large: ≥ {fmtNumber(threshold)} {unit}
            </text>
          </g>
        )}
        <text className={s.axisLabel} x={(M.left + w - M.right) / 2} y={h - 4} textAnchor="middle">
          Diameter ({unit})
        </text>
      </svg>
      <SizeTable groups={groups} threshold={threshold} unit={unit} />
    </div>
  );
}

/** The counts and medians per condition, for screen readers. */
function SizeTable({ groups, threshold, unit }: { groups: SizeGroup[]; threshold: number | null; unit: string }) {
  return (
    <table className="visually-hidden">
      <caption>Structure diameters per condition</caption>
      <thead>
        <tr>
          <th>Condition</th>
          <th>Structures</th>
          <th>Median diameter ({unit})</th>
          {threshold !== null && <th>Large (≥ {fmtNumber(threshold)} {unit})</th>}
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <tr key={g.name}>
            <td>{g.name}</td>
            <td>{g.values.length}</td>
            <td>{fmtNumber(median(g.values))}</td>
            {threshold !== null && <td>{large(g, threshold)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
