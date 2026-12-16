import { scaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { useWidth } from "./hooks";
import { ChartFrame } from "./ChartFrame";
import { circularBins, type RoundBin } from "./chartModel";
import s from "./charts.module.css";
import { LEGEND, TICKS, GRID, frame } from "./chartMargins";

/** Angles of one group (a condition): its name, colour index and values in degrees. */
export interface AngleGroup {
  name: string;
  series: number;
  values: number[];
  /** A colour the user chose (the control's), in place of its series colour. */
  color?: string;
}

const R = 84;
const PAD = frame(12 * GRID, { top: 13 * GRID, right: 12 * GRID, bottom: 6 * GRID });
const BIN = 15;
/** A rose's key above it, left of its centre (px); its degree and ring labels' distance out from the rim or below the centre. */
const KEY_X = 40;
const TICK_OUT = 12;

const rad = (deg: number) => (deg * Math.PI) / 180;
/** A point `r` from the centre at `deg` (0° to the right, counter-clockwise, as angles are measured). */
const at = (cx: number, cy: number, r: number, deg: number): [number, number] => [cx + r * Math.cos(rad(deg)), cy - r * Math.sin(rad(deg))];

function wedge(cx: number, cy: number, r: number, b: RoundBin): string {
  const [x0, y0] = at(cx, cy, r, b.start);
  const [x1, y1] = at(cx, cy, r, b.end);
  return `M${cx} ${cy}L${x0} ${y0}A${r} ${r} 0 0 0 ${x1} ${y1}Z`;
}

const peak = (bins: RoundBin[]) => bins.reduce((best, b) => (b.count > best.count ? b : best), bins[0]!);

/**
 * Angles as a rose per group: the circle cut into 15° slices, each wedge reaching out
 * further the more values fall in it (its area grows with the count). An axis (0–180°)
 * draws as a half circle, since 10° and 190° are the same line; a direction as a full one.
 */
const binnedOf = (groups: AngleGroup[], period: 180 | 360) => groups.map((g) => ({ ...g, bins: circularBins(g.values, period, BIN) }));
const describeRose = (binned: ReturnType<typeof binnedOf>, things: string) =>
  binned.map((g) => (g.values.length ? `${g.name}: ${g.values.length} ${things}, most between ${peak(g.bins).start}° and ${peak(g.bins).end}°` : `${g.name}: none`)).join("; ");

/** The rose alone, without its frame: for a board panel, whose head names the measure already. */
export function RoseOnly({ groups, period, title, things }: { groups: AngleGroup[]; period: 180 | 360; title: string; things: string }) {
  const binned = binnedOf(groups, period);
  return <RosePlot groups={binned} period={period} things={things} label={`${title}. ${describeRose(binned, things)}`} />;
}

export function RoseChart({ groups, period, title, help, things }: { groups: AngleGroup[]; period: 180 | 360; title: string; help?: string; things: string }) {
  const binned = binnedOf(groups, period);
  const describe = describeRose(binned, things);
  const data = {
    columns: ["Group", "Angle", things.charAt(0).toUpperCase() + things.slice(1)],
    rows: binned.flatMap((g) => g.bins.map((b) => [g.name, `${b.start}–${b.end}°`, b.count])),
  };
  return (
    <ChartFrame title={title} help={help} data={data}>
      <RosePlot groups={binned} period={period} things={things} label={`${title}. ${describe}`} />
    </ChartFrame>
  );
}

function RosePlot({ groups, period, label, things }: { groups: (AngleGroup & { bins: RoundBin[] })[]; period: 180 | 360; label: string; things: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const w = Math.max(width, 2 * R + PAD.left + PAD.right);
  const cellW = 2 * R + PAD.left + PAD.right;
  const cellH = PAD.top + (period === 180 ? R : 2 * R) + PAD.bottom;
  const cols = Math.max(1, Math.floor(w / cellW));
  const h = Math.ceil(groups.length / cols) * cellH;
  const max = Math.max(1, ...groups.flatMap((g) => g.bins.map((b) => b.count)));
  const rings = scaleLinear().domain([0, max]).ticks(TICKS.rings).filter((t) => t > 0 && Number.isInteger(t));
  const radius = (c: number) => R * Math.sqrt(c / max);
  return (
    <div ref={ref} className={s.plot}>
      <svg width={w} height={h} role="img" aria-label={label}>
        {groups.map((g, i) => {
          const cx = (i % cols) * cellW + cellW / 2;
          const cy = Math.floor(i / cols) * cellH + PAD.top + R;
          return <Rose key={g.name} group={g} cx={cx} cy={cy} period={period} rings={rings} radius={radius} things={things} />;
        })}
      </svg>
    </div>
  );
}

interface RoseProps {
  group: AngleGroup & { bins: RoundBin[] };
  cx: number;
  cy: number;
  period: 180 | 360;
  rings: number[];
  radius: (count: number) => number;
}

/** One group's rose: count rings, angle spokes and labels, its wedges, and its name with n above. */
function Rose({ group: g, cx, cy, period, rings, radius, things }: RoseProps & { things: string }) {
  const spokes = period === 180 ? [0, 45, 90, 135, 180] : [0, 90, 180, 270];
  const arc = (r: number) => (period === 180 ? `M${cx + r} ${cy}A${r} ${r} 0 0 0 ${cx - r} ${cy}` : `M${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}`);
  const top = cy - R - 34;
  return (
    <g>
      <circle className={s.swatch} cx={cx - KEY_X} cy={top} r={LEGEND.r} style={{ fill: (g.color ?? seriesVar(g.series)) }} />
      <text className={s.category} x={cx - KEY_X + LEGEND.textX - LEGEND.swatchX} y={top} dy="0.32em">
        {g.name.length > 14 ? `${g.name.slice(0, 13)}…` : g.name}
        <tspan className={s.n}>
          {" "}
          {g.values.length} {g.values.length === 1 ? things.replace(/s$/, "") : things}
        </tspan>
      </text>
      {[...rings, null].map((t) => (
        <path key={t ?? "edge"} className={t === null ? s.axis : s.ring} d={arc(t === null ? R : radius(t))} fill="none" />
      ))}
      {spokes.map((deg) => {
        const [x1, y1] = at(cx, cy, R, deg);
        const [lx, ly] = at(cx, cy, R + TICK_OUT, deg);
        return (
          <g key={deg}>
            <line className={s.grid} x1={cx} y1={cy} x2={x1} y2={y1} />
            <text className={s.tick} x={lx} y={ly} dy="0.32em" textAnchor={Math.abs(lx - cx) < 4 ? "middle" : lx > cx ? "start" : "end"}>
              {deg}°
            </text>
          </g>
        );
      })}
      {g.bins.map((b) => b.count > 0 && <path key={b.start} className={s.wedge} d={wedge(cx, cy, radius(b.count), b)} style={{ fill: (g.color ?? seriesVar(g.series)) }} />)}
      {rings.map((t) => (
        <text key={t} className={s.tick} x={cx + radius(t)} y={cy + TICK_OUT} textAnchor="middle">
          {t}
        </text>
      ))}
    </g>
  );
}
