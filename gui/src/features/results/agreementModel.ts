// Two methods compared (agreement.csv, agreement_points.csv, agreement_ranking.csv, agreement_ratio.csv), read for
// their Results views. Pure functions; every number is the table's own.

import { type AnalysisId, type Scalar, type Table } from "@/api/types";
import { conditionSeries, CONTROL_SERIES } from "@/lib/color";
import { fmtValue, MISSING } from "@/lib/format";
import { inProse } from "@/lib/metrics";
import { qText, sigText } from "./board/words";
import type { ScatterGroup } from "./chartModel";
import type { DotRow } from "./DotChart";
import { CI_WORDS } from "@/lib/copy";
import { columnLabel } from "@/lib/columnLabel";
import { col, num, str } from "./tableCells";
import { type Estimate, estimate, estimateText, methodName, signed } from "./estimates";

/** One row of agreement.csv: a subset of the samples and its agreement statistics. */
export interface Agreement {
  subset: string;
  a: string;
  b: string;
  n: number | null;
  bias: Estimate;
  lower: Estimate;
  upper: Estimate;
  ccc: Estimate;
  icc: Estimate;
  pearson: number | null;
  spearman: number | null;
}

/**
 * Agreement's answer in words, for every sample together: the bias, called clear only when its
 * 95% interval leaves out 0, and the limits of agreement, between which about 95% of samples' differences fall.
 * `a` and `b` are the two methods' names; every number is agreement.csv's own.
 */
export function agreementVerdict(all: Agreement | undefined, a: string, b: string, unit = ""): string {
  if (!all || all.bias.value === null) return "Too few samples to measure how the two methods agree.";
  const { value, low, high } = all.bias;
  const u = unit ? ` ${unit}` : "";
  const ci = low !== null && high !== null ? `, ${CI_WORDS} CI ${signed(low)} to ${signed(high)}${u}` : "";
  const clear = low !== null && high !== null && (low > 0 || high < 0);
  const bias = clear ? `${a} reads ${value > 0 ? "higher" : "lower"} than ${b} on average (bias ${signed(value)}${u}${ci}).` : `No clear bias between ${a} and ${b} (bias ${signed(value)}${u}${ci}).`;
  const limits = all.lower.value !== null && all.upper.value !== null ? ` For about ${CI_WORDS} of samples, the two values differ by ${signed(all.lower.value)} to ${signed(all.upper.value)}${u} (limits of agreement, n = ${all.n ?? MISSING}).` : "";
  return `${bias}${limits}`;
}

/** Times `k` an estimate and its interval. */
const scaled = (e: Estimate, k: number): Estimate => ({ ...e, value: e.value === null ? null : e.value * k, low: e.low === null ? null : e.low * k, high: e.high === null ? null : e.high * k });

/**
 * An agreement of two measures every other screen shows as a percentage (fractions in the table), in
 * percentage points: its bias and limits times 100. The concordance and correlations have no unit.
 */
export const inPoints = (r: Agreement): Agreement => ({ ...r, bias: scaled(r.bias, 100), lower: scaled(r.lower, 100), upper: scaled(r.upper, 100) });

/** agreement_points.csv with its means and differences in percent (`inPoints`). */
export function pointsInPercent(t: Table): Table {
  const cols = ["mean", "difference"].map((c) => t.columns.indexOf(c));
  return { ...t, rows: t.rows.map((r) => r.map((v, i) => (cols.includes(i) && typeof v === "number" ? v * 100 : v))) };
}

/** agreement.csv's name for every sample together (`table_agreement.ALL`), and what the screen calls it. */
const ALL_ROWS = "all rows";
const ALL_SAMPLES = "All samples";
const subsetWords = (s: string) => (s === ALL_ROWS ? ALL_SAMPLES : s);

export function agreementRows(t: Table): Agreement[] {
  return t.rows.map((r) => ({
    subset: subsetWords(str(t, r, "subset")),
    a: str(t, r, "method_a"),
    b: str(t, r, "method_b"),
    n: num(t, r, "n"),
    bias: estimate(t, r, "bias"),
    lower: estimate(t, r, "loa_lower"),
    upper: estimate(t, r, "loa_upper"),
    ccc: estimate(t, r, "ccc"),
    icc: estimate(t, r, "icc"),
    pearson: num(t, r, "pearson"),
    spearman: num(t, r, "spearman"),
  }));
}

/** Each subset's bias, its 95% limits of agreement drawn as the whisker (not a confidence interval). */
export function biasRows(rows: readonly Agreement[]): DotRow[] {
  return rows.map((r) => {
    const { value } = r.bias;
    const [low, high] = [r.lower.value, r.upper.value];
    const limits = low !== null && high !== null ? `limits ${signed(low)} to ${signed(high)}` : "too few samples for limits";
    return { key: `bias-${r.subset}`, label: r.subset, value, low, high, note: value === null ? "too few samples" : `bias ${signed(value)}, ${limits}` };
  });
}

/** Pearson's r and Spearman's ρ of each subset, two rows each. */
export function correlationRows(rows: readonly Agreement[]): DotRow[] {
  return rows.flatMap((r) =>
    ([[columnLabel("pearson", null), r.pearson], [columnLabel("spearman", null), r.spearman]] as const).map(([sub, value]) => ({
      key: `${sub}-${r.subset}`,
      label: r.subset,
      sub,
      value,
      note: value === null ? "too few samples" : signed(value),
    })),
  );
}

/** agreement_points.csv as one scatter group per subset: x the mean of the two methods, y their difference. */
export function blandAltmanGroups(t: Table, conditions: { order: readonly string[]; control: string | null } = { order: [], control: null }): ScatterGroup[] {
  const names: string[] = [];
  for (const r of t.rows) if (!names.includes(str(t, r, "subset"))) names.push(str(t, r, "subset"));
  // a condition keeps the colour the run it was read from gives it (its control grey); every sample together takes the next
  const named = names.filter((n) => n !== ALL_ROWS);
  const colours = conditionSeries(named, conditions.control, conditions.order);
  const free = [...Array(colours.length + 2).keys()].find((i) => i !== CONTROL_SERIES && !colours.includes(i)) ?? 0;
  const seriesOf = (name: string) => (name === ALL_ROWS ? free : colours[named.indexOf(name)]!);
  return names.map((name) => ({
    name,
    series: seriesOf(name),
    points: t.rows.flatMap((r, i) => {
      const x = num(t, r, "mean");
      const y = num(t, r, "difference");
      return str(t, r, "subset") === name && x !== null && y !== null ? [{ x, y, label: `Sample ${i + 1}` }] : [];
    }),
  })).map((g) => ({ ...g, name: subsetWords(g.name) }));
}

/** CCC or ICC per subset as dot-chart rows, each with its interval. */
export function concordanceRows(rows: readonly Agreement[], which: "ccc" | "icc"): DotRow[] {
  return rows.map((r) => ({
    key: `${which}-${r.subset}`,
    label: r.subset,
    value: r[which].value,
    low: r[which].low,
    high: r[which].high,
    note: r[which].value === null ? "too few samples" : estimateText(r[which]),
  }));
}

/** A yes/no cell as pandas writes it ("True") or the table reads it back (true). */
const isTrue = (v: string) => v.toLowerCase() === "true";

/** A ranking's number, as its table shows it: three significant figures, the real minus. */
const rankNumber = (v: number | null) => (v === null ? MISSING : sigText(v));

/** What a ranked method's bias is, by the two readings the table gives: its one-sample t-test at the Bonferroni level
    across the methods (`unbiased` false: significant), and its 95% interval, which is not corrected (it can exclude 0 when
    the corrected test does not). */
type BiasFinding = "significant" | "ci" | "none";

function biasFinding(t: Table, r: Scalar[]): BiasFinding {
  if (!isTrue(str(t, r, "unbiased"))) return "significant";
  const [lo, hi] = [num(t, r, "bias_ci_low"), num(t, r, "bias_ci_high")];
  return lo !== null && hi !== null && (lo > 0 || hi < 0) ? "ci" : "none";
}

/** A bias finding in words, as the ranking's table and notes say it. */
const BIAS_WORDS: Record<BiasFinding, string> = {
  significant: "significant bias",
  ci: `bias detected by the ${CI_WORDS} CI only, not significant after Bonferroni`,
  none: "no bias detected",
};

/** agreement_ranking.csv: each method's mean absolute error, the whisker ± its residual SD; filled when no bias is detected by either reading. */
export function rankingRows(t: Table, tool: AnalysisId | null = null): DotRow[] {
  return t.rows.map((r) => {
    const [mae, sd, bias] = [num(t, r, "mae"), num(t, r, "residual_sd"), num(t, r, "mean_bias")];
    const finding = biasFinding(t, r);
    // p in the one p/q style (lib/format `fmtStat`), as its column shows it, so the chart and the table agree
    const pv = num(t, r, "bias_p");
    const p = qText(pv, "p");
    const [lo, hi] = [num(t, r, "bias_ci_low"), num(t, r, "bias_ci_high")];
    // three significant figures throughout, so an interval end near 0 is never shown as 0
    const ci = lo !== null && hi !== null ? ` (${CI_WORDS} CI ${rankNumber(lo)} to ${rankNumber(hi)})` : "";
    const level = num(t, r, "bonferroni_alpha");
    const against = level !== null ? ` (Bonferroni α ${rankNumber(level)})` : "";
    return {
      key: `rank-${str(t, r, "method")}`,
      label: methodName(str(t, r, "method"), tool),
      value: mae,
      low: mae !== null && sd !== null ? mae - sd : null,
      high: mae !== null && sd !== null ? mae + sd : null,
      mark: finding === "none" ? "filled" : "hollow",
      note: `MAE ${rankNumber(mae)}, bias ${rankNumber(bias)}${ci}: ${BIAS_WORDS[finding]}, ${p}${against}`,
    };
  });
}

/** The ranking's answer: the method closest to the reference, then which show a significant bias and which do not. */
export function rankingVerdict(t: Table, tool: AnalysisId | null = null): string {
  const r = t.rows[0];
  if (!r) return "";
  const reference = methodName(str(t, r, "reference"), tool);
  const names = (want: BiasFinding) => t.rows.filter((x) => biasFinding(t, x) === want).map((x) => methodName(str(t, x, "method"), tool));
  const [bad, ci, none] = [names("significant"), names("ci"), names("none")];
  const split = [
    `Significant bias (mean error tested against 0, one-sample t at a Bonferroni level across the ${t.rows.length} methods): ${bad.join(", ") || "none"}.`,
    ci.length ? `Bias detected by the ${CI_WORDS} CI, which excludes 0, but not significant after Bonferroni: ${ci.join(", ")}.` : "",
    `No bias detected by either (not proof of none): ${none.join(", ") || "none"}.`,
  ]
    .filter(Boolean)
    .join(" ");
  // a reference built from the methods ranked (a consensus of counts) favours them: the ranking is partly circular
  const circular = /consensus/i.test(str(t, r, "reference")) ? ` The reference, ${inProse(reference)}, combines methods ranked here, so this ranking is partly circular.` : "";
  return `Closest to ${reference}: ${methodName(str(t, r, "method"), tool)} (mean absolute error ${rankNumber(num(t, r, "mae"))}). ${split}${circular}`;
}

/** The ranking's columns a table shows (the reference is in its title, the Bonferroni level in its help), each method by its name. */
// the bias's 95% CI is in each method's line on the chart, so the table fits the window
const RANKING_SHOWN = ["method", "n", "mae", "mean_bias", "residual_sd", "bias_p", "bias_finding", "ccc", "spearman"];
export function rankingTable(t: Table, tool: AnalysisId | null = null): Table {
  const keep = RANKING_SHOWN.filter((c) => col(t, c) >= 0 || (c === "bias_finding" && col(t, "unbiased") >= 0));
  const cell = (r: Scalar[], c: string): Scalar => (c === "method" ? methodName(str(t, r, "method"), tool) : c === "bias_finding" ? BIAS_WORDS[biasFinding(t, r)] : r[col(t, c)]!);
  return { ...t, columns: keep, rows: t.rows.map((r) => keep.map((c) => cell(r, c))) };
}

/** agreement_ratio.csv's answer for every sample together: the ratio of the two methods, its interval and limits. */
export function ratioVerdict(t: Table, a: string, b: string): string {
  const r = t.rows[0];
  if (!r) return "";
  const x = (name: string) => `${fmtValue(num(t, r, name), 2)}×`;
  const out = num(t, r, "n_left_out") ?? 0;
  const left = out ? `; ${out} sample${out === 1 ? "" : "s"} with a value not above 0 left out` : "";
  return `${a} reads ${x("ratio")} ${b} on average (${CI_WORDS} CI ${x("ratio_ci_low")} to ${x("ratio_ci_high")}); for about ${CI_WORDS} of samples the ratio is ${x("loa_ratio_lower")} to ${x("loa_ratio_upper")} (n = ${num(t, r, "n") ?? MISSING}${left}).`;
}
