// The journal dot chart's geometry: value and condition scales, tick and value text,
// and the box a box-and-dots figure draws. Pure functions of the drawn numbers.

import { scaleBand, scaleLinear, type ScaleBand, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { sigText } from "./words";
import { tickDecimals, type StripGroup, type ValueFormat } from "../summaryModel";

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DotScales {
  x: ScaleBand<string>;
  y: ScaleLinear<number, number>;
  ticks: number[];
  decimals: number;
}

/** Value (y) and condition (x) scales over every drawn value; zero is kept when nothing is negative. */
export function dotScales(groups: readonly StripGroup[], format: ValueFormat, w: number, h: number, m: Margins): DotScales {
  const all = groups.flatMap((g) => [...g.points.map((p) => p.value), ...(g.mean === null ? [] : [g.mean])]);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.08;
  const y = scaleLinear()
    .domain([lo >= 0 ? Math.max(0, lo - pad) : lo - pad, hi + pad])
    .range([h - m.bottom, m.top])
    .nice(4);
  const ticks = y.ticks(4);
  const x = scaleBand<string>()
    .domain(groups.map((g) => g.name))
    .range([m.left, w - m.right]);
  return { x, y, ticks, decimals: tickDecimals(ticks, format === "percent" ? 100 : 1) };
}

const nf = (d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const minus = (t: string) => t.replace(/^-/, "−");

/** An axis tick without its unit (the unit is in the panel's head): percent as 0–100. */
export function tickText(v: number, format: ValueFormat, decimals: number): string {
  if (format === "percent") return minus(nf(decimals).format(v * 100));
  if (format === "fold") return `${minus(nf(decimals).format(v))}×`;
  return minus(nf(decimals).format(v));
}

/** A mean written beside its bar, without its unit. */
export function bareValue(v: number, format: ValueFormat): string {
  if (format === "percent") return sigText(v * 100);
  if (format === "fold") return `${sigText(v)}×`;
  return sigText(v);
}

/** The quartiles and whisker ends (1.5 IQR, clipped to the data) of some values. */
export function boxOf(values: readonly number[]): { q1: number; median: number; q3: number; low: number; high: number } | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const at = (p: number) => {
    const i = (v.length - 1) * p;
    const k = Math.floor(i);
    return v[k]! + (v[Math.min(k + 1, v.length - 1)]! - v[k]!) * (i - k);
  };
  const [q1, median, q3] = [at(0.25), at(0.5), at(0.75)];
  const reach = 1.5 * (q3 - q1);
  return { q1, median, q3, low: v.find((x) => x >= q1 - reach)!, high: [...v].reverse().find((x) => x <= q3 + reach)! };
}

/** The samples line under a condition's name: "control, 3 samples", "4 samples and 1 extra". */
export function countText(g: StripGroup, control: boolean, noun = "samples"): string {
  const n = `${g.n} ${g.n === 1 ? noun.replace(/s$/, "") : noun}`;
  const extra = g.nAux ? ` and ${g.nAux} extra` : "";
  return `${control ? "control, " : ""}${n}${extra}`;
}

/** A condition's colour: the one the user chose, else its place among the condition colours. */
export const colorOf = (g: Pick<StripGroup, "series" | "color"> | undefined): string => g?.color ?? seriesVar(g?.series ?? 0);
