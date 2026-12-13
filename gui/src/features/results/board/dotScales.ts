// The journal dot chart's geometry: value and condition scales, tick and value text,
// and the box a box-and-dots figure draws. Pure functions of the drawn numbers.

import { scaleBand, scaleLinear, type ScaleBand, type ScaleLinear } from "d3-scale";
import { seriesVar } from "@/lib/color";
import { shownUnits } from "@/lib/metrics";
import { chartDecimals, fmtSig, sig3, spreadDecimals } from "@/lib/format";
import { boundSpan } from "./words";
import { tickDecimals, type StripGroup, type ValueFormat } from "../summaryModel";
import { DOMAIN_PAD, TICKS } from "../chartMargins";

/** The journal chart's fixed geometry (px; ems where named so). */
export const JOURNAL = {
  /** On screen: the label spacing's em, and the names' size. */
  screen: { em: 11, namePx: 12, left: 44 },
  /** On a figure the names are this much larger than its text, and the left gutter is `leftEm` ems of it plus `leftPx`,
      or the widest tick value and `tickRoomEm` ems more (on screen, that value and `tickLabel` px). */
  figure: { nameScale: 1.08, leftEm: 5.2, leftPx: 4, tickRoomEm: 2.6 },
  right: 12,
  /** A tick mark's length out from the axis, and its label's right edge left of the axis. */
  tick: 4,
  tickLabel: 10,
  /** The mean's value right of its bar; a box's width; the hover target round a dot; the key's words right of its dot; the bracket's label above it. */
  meanGap: 6,
  boxW: 32,
  hit: 9,
  keyGap: 6,
  bracketRise: 7,
  /** A column's centre as a share of its band: left of the middle, leaving room right for the mean's value. */
  columnAt: 0.45,
  /** The bracket's bar above the plot, and how far its ends drop toward the columns. */
  bracketTop: 12,
  bracketDrop: 10,
  /** The plot's top with no bracket above it; the mean labels' top bound inside the plot; the rows' value axis padding, as a share of its span. */
  topPlain: 14,
  plotTop: 2,
  rowsPad: 0.08,
} as const;

/** The journal chart's text sizes and side gutters: on screen (`fontPx` null), or on a figure with text `fontPx` px tall. One layout for the chart and the figure's width chooser (figure.ts). */
export function journalSides(fontPx: number | null): { em: number; namePx: number; left: number; right: number } {
  if (fontPx === null) return { em: JOURNAL.screen.em, namePx: JOURNAL.screen.namePx, left: JOURNAL.screen.left, right: JOURNAL.right };
  const f = JOURNAL.figure;
  return { em: fontPx, namePx: fontPx * f.nameScale, left: f.leftEm * fontPx + f.leftPx, right: JOURNAL.right };
}

/** The width of each condition's column between the gutters. */
export const columnBand = (w: number, n: number, sides: { left: number; right: number }) => (w - sides.left - sides.right) / Math.max(1, n);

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
  /** The one notation of the chart's ticks and mean labels. */
  numbers: ChartNumbers;
}

/**
 * One notation for every number a chart writes, its ticks and its mean labels alike: from a largest value of 100,000 in
 * thousands ("368 k", "51.2 k"), from a million in millions ("1.15 M", "0.99 M"), else the values as they are; and one
 * precision for the means (three significant figures of the largest, `chartDecimals`; a mean of counts to one decimal at
 * most, none when every mean is whole).
 */
export interface ChartNumbers {
  /** What each value is divided by, and the multiple's letter after it ("" for none). */
  div: number;
  suffix: string;
  /** The decimals every mean label takes. */
  decimals: number;
}

/** The most decimals a compact chart's means take to keep the smallest readable. */
const MOST_DECIMALS = 3;

/** A chart's numbers as they are, each mean in its own three figures: what a single value is written in. */
export const PLAIN: ChartNumbers = { div: 1, suffix: "", decimals: -1 };

/** From this largest value a chart writes thousands ("k"), and from the next millions ("M"); the last: the least value
    the notation writes (millions down to 0.1 M, so "1.15 M" sits on a "1.5 M" axis, never "1,149 k" on "1,500 k": r13
    aes N8; never "0.080 M"). */
const COMPACT: readonly [number, number, string, number][] = [
  [1e6, 1e6, "M", 1e5],
  [1e5, 1e3, "k", 1e3],
];

/** Each group's standard error of the mean, from its primary samples (null with fewer than two). */
export function groupSems(groups: readonly StripGroup[]): (number | null)[] {
  return groups.map((g) => {
    const v = g.points.filter((p) => !p.aux && Number.isFinite(p.value)).map((p) => p.value);
    if (v.length < 2) return null;
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / (v.length - 1) / v.length);
  });
}

/** The notation of a chart of `groups` (`ChartNumbers`); its means at the decimals of their standard errors (`sems`, by
    default the groups' own: `spreadDecimals`), as the tables write them, where the values are written as they are. */
export function chartNumbers(groups: readonly StripGroup[], format: ValueFormat, sems: readonly (number | null)[] = groupSems(groups)): ChartNumbers {
  const k = format === "percent" ? 100 : 1;
  const largest = Math.max(0, ...drawnValues(groups).filter(Number.isFinite).map((v) => Math.abs(v * k)));
  // one prefix for the panel, and never a value below 1 with it ("80 k", never "0.080 M"): the largest prefix that
  // every non-zero mean and the first tick above 0 reach (r12 walk-2 L22)
  const firstTick = scaleLinear().domain([0, largest]).nice(TICKS.journal).ticks(TICKS.journal).find((t) => t > 0) ?? largest;
  const least = Math.min(firstTick, ...groups.flatMap((g) => (g.mean === null || g.mean === 0 ? [] : [Math.abs(g.mean * k)])));
  const [, div, suffix] = COMPACT.find(([at, , , floor]) => largest >= at && least >= floor) ?? [0, 1, ""];
  const means = groups.flatMap((g) => (g.mean === null ? [] : [(g.mean * k) / div]));
  const counts = format === "number" && groups.some((g) => g.points.length > 0) && groups.every((g) => g.points.every((p) => Number.isInteger(p.value)));
  // the largest's three figures, and at least two of the smallest (never "0.05 M" for 51,200 beside 1.15 M), at most MOST_DECIMALS more
  const smallest = Math.min(...means.map(Math.abs).filter((v) => v > 0));
  const twoOfSmallest = Number.isFinite(smallest) && smallest < 1 ? Math.min(MOST_DECIMALS, Math.ceil(-Math.log10(smallest)) + 1) : 0;
  const own = div === 1 ? spreadDecimals(sems.map((s) => (s === null ? null : s * k))) : undefined;
  const decimals = own ?? (counts && div === 1 ? (means.every(Number.isInteger) ? 0 : 1) : Math.max(chartDecimals(means), div > 1 ? twoOfSmallest : 0));
  return { div, suffix, decimals };
}

/** A number in a chart's notation: "368 k", "51.2 k", "4.5". */
const inNotation = (v: number, n: ChartNumbers, decimals: number) =>
  // zero is "0" in any notation, never "0 k" or "0.0 M" (aes N8); past 999 k in millions to three figures, never "1,149 k" (r13 walk-6 M6)
  v === 0 && n.suffix ? "0" : n.suffix === "k" && Math.abs(v) >= 1e6 ? `${millions(v)}\u00a0M` : `${fmtSig(v / n.div, decimals < 0 ? undefined : decimals)}${n.suffix ? `\u00a0${n.suffix}` : ""}`;

/** `v` in millions to three significant figures, no trailing zeros: "1.15", "1", "1.2". */
const millions = (v: number) => sig3(v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }).replace(/^-/, "−");

/** Value (y) and condition (x) scales over every drawn value; zero is kept when nothing is negative. */
/** The least share of a value's size an axis spans: samples that agree to the third digit (59.001, 59.009) read as one level, never as ticks of 58.995…59.010. */
const LEAST_SPAN = 0.1;

/** The span a value axis pads from: the values' range, never less than `LEAST_SPAN` of their size (1 when every value is 0). */
export const valuePad = (lo: number, hi: number) => Math.max(hi - lo, LEAST_SPAN * Math.max(Math.abs(lo), Math.abs(hi))) || 1;

/** A value axis's lower end: 0 for a share (a share's axis starts at none), else just below the smallest value, never below 0 when none is negative. */
export const shareFloor = (format: ValueFormat, lo: number, pad: number) => (lo >= 0 ? (format === "percent" ? 0 : Math.max(0, lo - pad)) : lo - pad);

/** Every value a chart's value axis spans: the samples, the means and the bounds censored samples lie beyond (their arrows start there). */
export const drawnValues = (groups: readonly StripGroup[]) =>
  groups.flatMap((g) => [...g.points.map((p) => p.value), ...(g.mean === null ? [] : [g.mean]), ...(g.censoredBounds ?? []).filter((b): b is number => b !== null)]);

/** The `j`th of `k` marks spread evenly across `±reach` px about their line (0 for one alone). */
export const spreadAt = (j: number, k: number, reach: number) => (k < 2 ? 0 : -reach + (2 * reach * j) / (k - 1));

/** One censored sample's arrow, in words: "12 h: > 475 µm (right-censored)" (its own stack's bound, or "> the stack"). */
export const censoredText = (g: Pick<StripGroup, "name">, bound: number | null) => `${g.name}: ${boundText({ censorBound: bound })} (right-censored)`;

/** `pitched`: the width the conditions' columns take at their widest pitch, when less than `w`: they are centred in the
    chart, whose axis and gridlines still span all of `w`, so a chart fills its panel (r12 aes N5, walk-2 L23). */
export function dotScales(groups: readonly StripGroup[], format: ValueFormat, w: number, h: number, m: Margins, pitched = w): DotScales {
  const all = drawnValues(groups);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = valuePad(lo, hi) * DOMAIN_PAD.journal;
  // one sample a condition: no spread to zoom in on, so the axis starts at 0 (never 30.6–31.4 for one value)
  const single = lo >= 0 && groups.every((g) => g.points.length <= 1);
  const y = scaleLinear()
    .domain([single ? 0 : shareFloor(format, lo, pad), hi + pad])
    .range([h - m.bottom, m.top])
    .nice(TICKS.journal);
  // a share never passes 100 %: its axis stops there rather than at 120 %
  const [d0, d1] = y.domain() as [number, number];
  if (format === "percent" && lo >= 0 && hi <= 1 && d1 > 1) y.domain([d0, 1]);
  const ticks = y.ticks(TICKS.journal);
  const off = Math.max(0, (w - pitched) / 2);
  const x = scaleBand<string>()
    .domain(groups.map((g) => g.name))
    .range([m.left + off, w - m.right - off]);
  const numbers = chartNumbers(groups, format);
  return { x, y, ticks, decimals: tickDecimals(ticks, (format === "percent" ? 100 : 1) / numbers.div), numbers };
}

/** An axis tick without its unit (the unit is in the panel's head): percent as 0–100, in the chart's notation (`numbers`): "400 k". */
export function tickText(v: number, format: ValueFormat, decimals: number, numbers: ChartNumbers = PLAIN): string {
  return inNotation(format === "percent" ? v * 100 : v, numbers, decimals);
}

/**
 * A condition's mean as its chart writes it, without its unit (the unit is in the panel's head), in the chart's notation
 * and its one precision (`chartNumbers`): "6.7" beside "10.0", "368 k" beside "51.2 k". On its own (`PLAIN`) three
 * significant figures, and the mean of whole numbers (a count of pieces) to one decimal at most: "4.5" or "5".
 */
export function meanText(g: Pick<StripGroup, "mean" | "points">, format: ValueFormat, numbers: ChartNumbers = PLAIN): string {
  if (g.mean === null) return "";
  const v = format === "percent" ? g.mean * 100 : g.mean;
  if (numbers !== PLAIN) return inNotation(v, numbers, numbers.decimals);
  const counts = format === "number" && g.points.length > 0 && g.points.every((p) => Number.isInteger(p.value));
  return inNotation(v, numbers, counts && Math.abs(v) < 1e6 ? (Number.isInteger(v) ? 0 : 1) : -1);
}

/** How far a box's whiskers reach, in box heights (IQR): one number for the box and its caption (hc L7). */
export const WHISKER_IQR = 1.5;

/** The quartiles and whisker ends (`WHISKER_IQR`, clipped to the data) of some values. */
export function boxOf(values: readonly number[]): { q1: number; median: number; q3: number; low: number; high: number } | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const at = (p: number) => {
    const i = (v.length - 1) * p;
    const k = Math.floor(i);
    return v[k]! + (v[Math.min(k + 1, v.length - 1)]! - v[k]!) * (i - k);
  };
  const [q1, median, q3] = [at(0.25), at(0.5), at(0.75)];
  const reach = WHISKER_IQR * (q3 - q1);
  return { q1, median, q3, low: v.find((x) => x >= q1 - reach)!, high: [...v].reverse().find((x) => x <= q3 + reach)! };
}

const plural = (n: number, noun: string) => `${n} ${n === 1 ? noun.replace(/s$/, "") : noun}`;

/** Why a sample has no value, in the few words under its condition (the chart's key says it in full). */
export const NO_VALUE = "no value";

/**
 * The count under a condition's name, one short fact per line so that neighbouring
 * conditions never collide: "control"; the samples counted ("3 samples", or "4 of 5
 * samples" when some have no value); the extra fields drawn but not counted ("+1
 * extra"); the extra fields left out of a depth window they stop short of ("3 extra stop
 * short"); the samples beyond the depths sampled ("2 > 92 µm (right-censored)"), and the other samples without a
 * value and why ("1 no value", "2 no accepted fit").
 * The chart's key says what an extra field and a missing value are.
 */
export function countLines(g: StripGroup, control: boolean, why = NO_VALUE, noun = "samples"): string[] {
  const lacking = Math.max(0, g.nPrimary - g.n); // samples counted that have no value
  // time points counted as samples are said as what they are: time points of their files (r10 correctness L3)
  const unit = g.files === undefined ? noun : "time points";
  const of = g.files === undefined ? "" : ` of ${plural(g.files, "files")}`;
  const counted = `${lacking ? `${g.n} of ${plural(g.nPrimary, unit)}` : plural(g.n, unit)}${of}`;
  const short = g.short ? `${g.short} extra stop short` : "";
  // a value beyond the depths sampled is censored, not missing: said as its bound (λ's, in µm)
  const censored = Math.min(lacking, g.censoredAbove ?? 0);
  const beyond = censored ? `${censored} ${boundText(g)} (right-censored)` : "";
  const empty = Math.min(lacking - censored, g.noVolume ?? 0);
  const other = lacking - censored - empty;
  return [control ? "control" : "", counted, g.nAux ? `+${g.nAux} extra` : "", short, beyond, empty ? `${empty} no usable volume` : "", other ? `${other} ${why}` : ""].filter(Boolean);
}

/** The bound a censored value lies beyond: "> 475 µm" (λ's, in µm); stacks of different depths by their depths, never a
    range as a bound ("beyond their stacks' depths, 139–475 µm": r13 walk-2 L16); "> the stack" when the run did not record it. */
const boundText = (g: Pick<StripGroup, "censorBound" | "censorBoundTop">) => {
  if (g.censorBound == null) return "> the stack";
  const span = `${boundSpan(g.censorBound, g.censorBoundTop, (v) => String(sig3(v)))} ${shownUnits("µm")}`;
  return span.includes("–") ? `beyond their stacks' depths, ${span}` : `> ${span}`;
};

/**
 * What a condition with samples but no mean shows in place of its mean: the bound its values lie
 * beyond when they are right-censored ("> 475 µm", not missing), else why it has none.
 */
export const missingValue = (g: StripGroup, why = NO_VALUE): string =>
  (g.censoredAbove ?? 0) > 0 ? boundText(g) : (g.noVolume ?? 0) > 0 && !g.n ? "no usable volume" : why;

/** A condition's colour: the one the user chose, else its place among the condition colours. */
export const colorOf = (g: Pick<StripGroup, "series" | "color"> | undefined): string => g?.color ?? seriesVar(g?.series ?? 0);
