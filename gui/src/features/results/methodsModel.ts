// What the method commands wrote, read for their Results views: agreement between two
// methods (agreement.csv, agreement_points.csv), a segmentation scored against a ground
// truth (validation.csv, validation_ap.csv) and a trend across ordered groups
// (trend.csv, trend_means.csv). Pure functions; every number is the table's own.

import { orderOf } from "@/lib/trendOrder";
import { type AnalysisId, ROLE, type Scalar, type Table } from "@/api/types";
import { conditionSeries, CONTROL_SERIES } from "@/lib/color";
import { asFinite, fmtValue, upperFirst, MISSING } from "@/lib/format";
import { inProse, metricInfo, labelWithUnit } from "@/lib/metrics";
import { deltaText, isClear, qText, sigText, withFacts } from "./board/words";
import type { ScatterGroup } from "./chartModel";
import type { DotRow } from "./DotChart";
import { CI_WORDS } from "@/lib/copy";
import { trendMinGroups } from "@/lib/trendMin";
import { reasonInWords } from "@/lib/sameValues";
import { columnLabel } from "@/lib/columnLabel";

/** Values under this are written to three significant figures (`signed`), at most `MAX_DECIMALS` decimals. */
const SMALL = 0.1;
const MAX_DECIMALS = 10;

/** A number as `fmtValue` gives it, with the real minus: "−0.079"; a value that rounds to zero is "0", with no sign. */
export function signed(v: number | null | undefined): string {
  // below 0.1 the decimals reach three significant figures, so a small bound reads "0.000340", never "0"
  const a = Math.abs(v ?? 0);
  const t = fmtValue(v, a > 0 && a < SMALL ? Math.min(MAX_DECIMALS, Math.ceil(-Math.log10(a)) + 2) : undefined);
  return /^-?0(\.0*)?$/.test(t) ? "0" : t.replace(/^-/, "−");
}

export const col = (t: Table, name: string) => t.columns.indexOf(name);
export const num = (t: Table, r: Scalar[], name: string) => (col(t, name) < 0 ? null : asFinite(r[col(t, name)]));
export const str = (t: Table, r: Scalar[], name: string) => {
  const v = col(t, name) < 0 ? null : r[col(t, name)];
  return v === null || v === undefined ? "" : String(v);
};

/** An estimate with its confidence interval. */
export interface Estimate {
  value: number | null;
  low: number | null;
  high: number | null;
}

const estimate = (t: Table, r: Scalar[], name: string): Estimate => ({ value: num(t, r, name), low: num(t, r, `${name}_ci_low`), high: num(t, r, `${name}_ci_high`) });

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
export const ALL_SAMPLES = "All samples";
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

/** "0.12 (0.03 to 0.21)": an estimate and its interval in words. */
export function estimateText(e: Estimate): string {
  if (e.value === null) return MISSING;
  const ci = e.low !== null && e.high !== null ? ` (${signed(e.low)} to ${signed(e.high)})` : "";
  return `${signed(e.value)}${ci}`;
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

/** The scores of validation.csv, each a share from 0 to 1, in reading order, named as the tables name them. */
export const SCORES: { column: string; label: string }[] = ["dice", "f1", "precision", "recall", "mean_iou", "mAP"].map((column) => ({ column, label: columnLabel(column, null) }));

export function scoreRows(t: Table): DotRow[] {
  const r = t.rows[0];
  if (!r) return [];
  return SCORES.map((s) => {
    const value = num(t, r, s.column);
    return { key: s.column, label: s.label, value, note: value === null ? "not measured" : signed(value) };
  });
}

/** The object counts of validation.csv: matched, missed and extra objects. */
export function objectCounts(t: Table): { tp: number | null; fp: number | null; fn: number | null; iou: number | null } {
  const r = t.rows[0] ?? [];
  return { tp: num(t, r, "tp"), fp: num(t, r, "fp"), fn: num(t, r, "fn"), iou: num(t, r, "iou_threshold") };
}

/** A score's name in words ("F1 (objects found)"), or its column when it is not one of the scores. */
const scoreLabel = (column: string) => SCORES.find((s) => s.column === column)?.label ?? column;
/** A score's short name, for sentences: "F1", "Dice". */
const scoreShort = (column: string) => scoreLabel(column).replace(/ \(.*\)$/, "");

/** The answer of one image's scores, in words: what was found, then F1 and Dice at the overlap asked. */
export function validationVerdict(t: Table): string {
  const r = t.rows[0];
  if (!r) return "";
  const { tp, fp, fn, iou } = objectCounts(t);
  const truth = tp !== null && fn !== null ? tp + fn : null;
  return `Found ${tp ?? MISSING} of ${truth ?? MISSING} true objects, with ${fp ?? MISSING} extra (F1 ${fmtValue(num(t, r, "f1"))}, Dice ${fmtValue(num(t, r, "dice"))} at an overlap of ${iou ?? MISSING}).`;
}

/** The measures of a stats run's source table whose values may lie beyond the depths sampled, by their censoring column. */
const CENSORED_BY: Record<string, string> = { lambda_um: "lambda_censored" };

/** How many samples of the source table `t` have a value beyond the depths sampled (right-censored, so no value) for one of
    the measures a stats run tested (`metrics`, its run_config's); 0 when none of them can be censored. */
export function censoredSamples(t: Table, metrics: unknown): number {
  const tested = Array.isArray(metrics) ? metrics.map(String) : [];
  const columns = tested.flatMap((m) => (CENSORED_BY[m] ? [t.columns.indexOf(CENSORED_BY[m]!)] : [])).filter((i) => i >= 0);
  const role = t.columns.indexOf("role");
  return t.rows.filter((r) => (role < 0 || r[role] !== ROLE.aux) && columns.some((i) => r[i] === "above")).length;
}

/** The note on a stats run whose λ values lie beyond the depths sampled in `n` samples: left out of its tests and trends;
    `notTested`: why its λ trend was not tested (its trend.csv row's reason), said instead. */
export const censoredNote = (n: number, notTested?: string) =>
  notTested
    ? `λ lies beyond the depths sampled in ${n} ${n === 1 ? "sample" : "samples"} of the table (right-censored), and λ was not tested as a trend (${notTested}). Compare the AUC, which is not censored.`
    : `λ lies beyond the depths sampled in ${n} ${n === 1 ? "sample" : "samples"} of the table (right-censored): ${n === 1 ? "it has" : "they have"} no λ, so the λ tests and trends here rest on the measured samples alone, whose means are biased low, and a λ ranking or trend is not reliable. Compare the AUC, which is not censored.`;

/** How a folder's images were paired with their ground truths, when not all by name: the pairs guessed from their order
    in the folder (validation.csv's `paired_by`), and the images left with no partner (run_config's `unmatched`); "" when none. */
export function pairingNote(t: Table, unmatched: unknown): string {
  const guessed = t.rows.filter((r) => str(t, r, "paired_by") === "position").map((r) => `${str(t, r, "pred")} with ${str(t, r, "truth")}`);
  const lone = (k: string) => (unmatched && typeof unmatched === "object" && Array.isArray((unmatched as Record<string, unknown>)[k]) ? ((unmatched as Record<string, unknown[]>)[k] ?? []).map(String) : []);
  const [pred, truth] = [lone("pred"), lone("truth")];
  return [
    guessed.length ? `Paired by their order in the folder, as their names say nothing: ${guessed.join("; ")}.` : "",
    pred.length ? `Not scored, with no ground truth: ${pred.join(", ")}.` : "",
    truth.length ? `Ground truths with no segmentation: ${truth.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Whether validation.csv scored a whole folder (a row per image, with its condition). */
export const isBatch = (t: Table) => t.columns.includes("condition");

/** The summary's name for every image together (`validate_batch.ALL_IMAGES`). */
export const ALL_IMAGES = "all";

const interval = (low: number | null, high: number | null) => (low !== null && high !== null ? `${signed(low)} to ${signed(high)}` : null);

/** A whole folder's answer: F1 and Dice over every image, each mean with its 95% interval (validation_summary.csv). */
export function batchVerdict(summary: Table, iou: number | null): string {
  const all = summary.rows.filter((r) => str(summary, r, "condition") === ALL_IMAGES);
  const of = (m: string) => all.find((r) => str(summary, r, "measure") === m);
  const f1 = of("f1");
  if (!f1) return "";
  // below the bootstrap's minimum of images there is no interval, and the table says why (`ci_note`)
  const ci = (r: Scalar[]) => interval(num(summary, r, "ci_low"), num(summary, r, "ci_high"));
  const ciText = (r: Scalar[]) => (ci(r) ? `${CI_WORDS} CI ${ci(r)}` : str(summary, r, "ci_note") || `${CI_WORDS} CI —`);
  const dice = of("dice");
  const tail = dice ? `; Dice ${fmtValue(num(summary, dice, "mean"))} (${ci(dice) ?? (str(summary, dice, "ci_note") || MISSING)})` : "";
  return `F1 ${fmtValue(num(summary, f1, "mean"))} (${ciText(f1)}) over ${num(summary, f1, "n_images") ?? MISSING} images at an overlap of ${iou ?? MISSING}${tail}.`;
}

/** validation_summary.csv as dot-chart rows: each score's mean and interval, over every image and per condition. */
export function summaryScoreRows(summary: Table): DotRow[] {
  return summary.rows.map((r) => {
    const condition = str(summary, r, "condition");
    const [value, low, high] = [num(summary, r, "mean"), num(summary, r, "ci_low"), num(summary, r, "ci_high")];
    const n = num(summary, r, "n_images");
    // why a mean has no interval is said once under the chart (`summaryNoInterval`), never on every row (r15 quant walk S11)
    return { key: `${str(summary, r, "measure")}-${condition}`, label: scoreLabel(str(summary, r, "measure")), sub: condition === ALL_IMAGES ? "All images" : condition, value, low, high, note: value === null ? "not measured" : `${fmtValue(value)}, n = ${n ?? MISSING}` };
  });
}

/** validation_ap.csv of a folder: each condition's mean average precision at each overlap, overlaps in order. */
export function apByCondition(t: Table): DotRow[] {
  const sums = new Map<string, { iou: number; condition: string; total: number; n: number }>();
  for (const r of t.rows) {
    const [iou, ap] = [num(t, r, "iou_threshold"), num(t, r, "ap")];
    if (iou === null || ap === null) continue;
    const condition = str(t, r, "condition");
    const key = `${iou}|${condition}`;
    const prev = sums.get(key) ?? { iou, condition, total: 0, n: 0 };
    sums.set(key, { ...prev, total: prev.total + ap, n: prev.n + 1 });
  }
  return [...sums.values()]
    .sort((a, b) => a.iou - b.iou)
    .map((x) => ({ key: `ap-${x.iou}-${x.condition}`, label: `IoU ${x.iou.toFixed(2)}`, sub: x.condition, value: x.total / x.n, note: `${fmtValue(x.total / x.n)}, ${x.n} image${x.n === 1 ? "" : "s"}` }));
}

/** validation_paired.csv as dot-chart rows: each score's paired mean difference and its 95% interval. */
export function pairedRows(t: Table): DotRow[] {
  return t.rows.map((r) => {
    const [value, low, high] = [num(t, r, "mean_difference"), num(t, r, "ci_low"), num(t, r, "ci_high")];
    return { key: `paired-${str(t, r, "measure")}`, label: scoreLabel(str(t, r, "measure")), value, low, high, note: value === null ? MISSING : `${signed(value)} (${interval(low, high) ?? MISSING})` };
  });
}

/** The comparison's answer for F1 (else its first score), naming the `other` segmentation: a difference called clear only when its interval leaves out 0. */
export function pairedVerdict(t: Table, other = "the other segmentation"): string {
  const r = t.rows.find((x) => str(t, x, "measure") === "f1") ?? t.rows[0];
  if (!r) return "";
  const name = scoreShort(str(t, r, "measure"));
  const [d, low, high] = [num(t, r, "mean_difference"), num(t, r, "ci_low"), num(t, r, "ci_high")];
  const facts = `Wilcoxon ${qText(num(t, r, "p_value"), "p")}, n = ${num(t, r, "n_images") ?? MISSING} images`;
  const clear = d !== null && low !== null && high !== null && (low > 0 || high < 0);
  if (!clear) return `No clear difference in ${name} from ${other} (${signed(d)}, ${CI_WORDS} CI ${interval(low, high) ?? MISSING}; ${facts}).`;
  return `${name} is ${d > 0 ? "higher" : "lower"} here than in ${other}, by ${fmtValue(Math.abs(d))} (${CI_WORDS} CI ${interval(low, high)}; ${facts}).`;
}

/** validation_ap.csv: average precision at each overlap threshold. */
export function apRows(t: Table): DotRow[] {
  return t.rows.map((r, i) => {
    const iou = num(t, r, "iou_threshold");
    const value = num(t, r, "ap");
    return { key: `ap-${i}`, label: `IoU ${iou === null ? MISSING : iou.toFixed(2)}`, value, note: value === null ? MISSING : signed(value) };
  });
}

/** One measure's trend: Spearman's ρ and the Jonckheere–Terpstra test over the ordered groups. */
export interface Trend {
  metric: string;
  order: string;
  n: number | null;
  rho: number | null;
  rhoP: number | null;
  rhoQ: number | null;
  j: number | null;
  z: number | null;
  jtP: number | null;
  jtQ: number | null;
  reason: string;
  /** The groups the tests ran over (those with a value). */
  nGroups?: number | null;
  /** The groups of the order with no value for the measure (e.g. every λ beyond the depths sampled): left out of the tests. */
  missing?: string[];
}

/** trend.csv (two rows per measure, one per test) as one trend per measure; `groups` (trend_means.csv's, in order) names
    the groups each measure's tests left out for having no value. */
export function trends(t: Table, groups: readonly string[] = []): Trend[] {
  const out = new Map<string, Trend>();
  for (const r of t.rows) {
    const metric = str(t, r, "metric");
    const order = str(t, r, "order");
    const ran = orderOf({ order });
    const prev = out.get(metric) ?? {
      metric, order, n: num(t, r, "n"), rho: null, rhoP: null, rhoQ: null, j: null, z: null, jtP: null, jtQ: null, reason: reasonInWords(str(t, r, "reason"), metric),
      nGroups: num(t, r, "n_groups"), missing: groups.filter((g) => !ran.includes(g)),
    };
    const spearman = str(t, r, "test").startsWith("Spearman");
    const stat = num(t, r, "statistic");
    const [p, q] = [num(t, r, "p"), num(t, r, "q")];
    out.set(metric, spearman ? { ...prev, rho: stat, rhoP: p, rhoQ: q } : { ...prev, j: stat, z: num(t, r, "z"), jtP: p, jtQ: q });
  }
  return [...out.values()];
}

/**
 * The order the trends were tested in, first to last, as the run recorded it ("Order tested: Glass → Agar 0.5 →
 * Agar 1.0"); a measure whose tests left a group out (no value) says its own order, one not tested none.
 */
export function orderTested(found: readonly Trend[], label: (metric: string) => string): string {
  const arrows = (order: string) => orderOf({ order }).join(" → ");
  // a measure not tested (a reason and no p) was tested in no order
  const ran = found.filter((tr) => tr.order && trendTested(tr));
  const orders = [...new Set(ran.map((tr) => tr.order))];
  if (!orders.length) return "";
  if (orders.length === 1) return `Order tested, first to last: ${arrows(orders[0]!)}.`;
  return `Orders tested, first to last: ${ran.map((tr) => `${label(tr.metric)}: ${arrows(tr.order)}`).join("; ")}.`;
}

/** "Spearman ρ +0.91, p = 0.0001; Jonckheere–Terpstra J 120 (z 3.2), p = 0.001; n = 20" for a trend. */
export function trendText(tr: Trend): string {
  if (tr.rhoP === null && tr.jtP === null) return tr.reason ? `Not tested: ${tr.reason.replace(/:\s*not a trend$/, ", not a trend")}` : "Not tested"; // one colon (r15 corr N3)
  // ρ as the verdict beside it says it (two decimals, signed), the test's name with its en dash (r10 walk-5 L11)
  const rho = `Spearman ρ ${deltaText(tr.rho)}, ${qText(tr.rhoP, "p")}`;
  const jt = `Jonckheere–Terpstra J ${signed(tr.j)} (z ${tr.z === null ? MISSING : fmtValue(tr.z, 2).replace(/^-/, "−")}), ${qText(tr.jtP, "p")}`; // z at two decimals in every row, never "z 1" beside "z 1.22" (r15 ood L3)
  return `${rho}; ${jt}; n = ${tr.n ?? MISSING}`;
}

/**
 * A trend's answer in one line: whether `label` rises or falls along the order, called clear
 * only when the ordered-trend test (Jonckheere–Terpstra; Spearman's when it alone ran) has
 * q < 0.05, its direction that test's sign; the numbers are the table's own.
 */
export function trendVerdict(tr: Trend, label: string): string {
  if (tr.rhoP === null && tr.jtP === null) return `${label}: not tested${tr.reason ? ` (${tr.reason})` : ""}.`;
  const jt = tr.jtQ !== null;
  const [q, sign] = jt ? [tr.jtQ, tr.z ?? 0] : [tr.rhoQ, tr.rho ?? 0];
  // each statistic beside its own q: the ordered-trend test's, then Spearman's ρ with ρ's
  const rho = `Spearman ρ ${deltaText(tr.rho)}${jt ? `, ${qText(tr.rhoQ)}` : ""}`;
  const facts = `${jt ? "Jonckheere–Terpstra " : "Spearman "}${qText(q)}, ${rho}, n = ${tr.n ?? MISSING}`;
  if (partialTrend(tr)) return `${label}: no trend along the whole order can be read. ${coverText(tr)} (${facts}).`;
  // a measure as a noun ("share of signal in the largest piece"); a column named by a preposition is not preceded by another "in"
  const noun = inProse(label);
  if (!isClear(q) || sign === 0) return `No clear trend ${/^in\b/i.test(noun) ? "" : "in "}${noun} along the order (${facts}).`;
  return `${upperFirst(noun)} ${sign > 0 ? "rises" : "falls"} along the order: a clear trend (${facts}).`;
}

/** A measure named mid-sentence: in prose, and a name in Title Case (every word capitalised, as a table's column may be:
    "Nucleus Volume CV") in sentence case ("nucleus volume CV"); a word in capitals stays. */
function midSentence(label: string): string {
  const words = label.match(/\p{L}+/gu) ?? [];
  const titled = words.filter((w) => /^\p{Lu}\p{Ll}+$/u.test(w));
  const title = titled.length >= 2 && words.every((w) => /^\p{Lu}/u.test(w));
  return title ? label.replace(/\p{L}+/gu, (w) => (/^\p{Lu}\p{Ll}+$/u.test(w) ? w.toLowerCase() : w)) : inProse(label);
}

/** The tests ran over fewer groups than a trend needs, or left groups of the order out: what they show is not a trend along the order. */
const partialTrend = (tr: Trend) => (tr.missing?.length ?? 0) > 0 || (tr.nGroups ?? (tr.order ? orderOf(tr).length : trendMinGroups())) < trendMinGroups();
/** Why a measure's groups had no value: λ may lie beyond the stack (right-censored) or have no accepted fit. */
const missingWhy = (tr: Trend) => (metricInfo(tr.metric).censored ? " (λ beyond the depths sampled, right-censored, or no accepted fit)" : "");

/** Which groups a partial trend's tests covered, and which they left out. */
function coverText(tr: Trend): string {
  const ran = orderOf(tr);
  const missing = tr.missing ?? [];
  const total = ran.length + missing.length;
  const covered = `The tests covered ${ran.length} of the ${total} groups (${ran.join(", ")})`;
  const out = missing.length ? `; ${missing.join(", ")} had no value${missingWhy(tr)}, so ${missing.length === 1 ? "it was" : "they were"} left out` : "";
  return `${covered}${out}${ran.length < trendMinGroups() ? `, fewer than the ${trendMinGroups()} a trend needs` : ""}`;
}

const trendTested = (tr: Trend) => tr.rhoP !== null || tr.jtP !== null;
/** The q a trend is called by (the ordered-trend test's; Spearman's when it alone ran) and its direction. */
const trendQ = (tr: Trend) => (tr.jtQ !== null ? tr.jtQ : tr.rhoQ);
/** The raw p of the test a trend is called by: breaks ties in q, which BH can give several measures (r14 ood N4). */
const trendP = (tr: Trend) => (tr.jtQ !== null ? tr.jtP : tr.rhoP);
const trendSign = (tr: Trend) => Math.sign((tr.jtQ !== null ? tr.z : tr.rho) ?? 0);
const isClearTrend = (tr: Trend) => isClear(trendQ(tr)) && trendSign(tr) !== 0 && !partialTrend(tr);
/** ρ as each measure's line and the table give it: two decimals, signed (one precision for one statistic). */
const rhoText = (rho: number | null) => deltaText(rho);
/** A full-depth window (its AUC over each stack's own depth): compared after any fixed window, so a trend leads with a window all stacks share. */
const fullDepth = (tr: Trend) => /_full$/.test(tr.metric);

/** Several measures' trends in one line, the strongest first (smallest q, then smallest raw p, then largest |ρ|): "Clear rising trend
 * in AUC 0–200 (ρ 0.913, q = 7.6×10⁻¹¹); also clear in …; not clear in …". Null for a single measure tested, whose own verdict says it all. */
export function trendHeadline(found: readonly Trend[], labelOfColumn: (metric: string) => string): string | null {
  // a name in prose without a unit in parentheses ("NN distance (µm)"): its statistics' parentheses follow it (r13 paper N14)
  const labelOf = (m: string) => labelOfColumn(m).replace(/ \([^(),]{1,12}\)$/, "");
  const ran = found.filter(trendTested);
  // a measure whose tests covered only part of the order is not read as a trend at all: said apart, never "not clear (q …)"
  const partial = ran.filter(partialTrend);
  const strongest = ran.filter((tr) => !partialTrend(tr)).sort((a, b) => (trendQ(a) ?? 1) - (trendQ(b) ?? 1) || (trendP(a) ?? 1) - (trendP(b) ?? 1) || (a.rhoP ?? 1) - (b.rhoP ?? 1) || Math.abs(b.rho ?? 0) - Math.abs(a.rho ?? 0));
  // a clear fixed window leads before a full depth, whose areas may span different depths
  const lead = strongest.find((tr) => isClearTrend(tr) && !fullDepth(tr));
  const tested = lead ? [lead, ...strongest.filter((tr) => tr !== lead)] : strongest;
  const best = tested[0];
  if (found.length < 2 || !ran.length) return null;
  const unread = partial.length ? ` ${partialText(partial, labelOf)}` : "";
  if (!best) return unread.trim();
  // each statistic with its own q, never ρ beside the other test's
  const facts = best.jtQ !== null ? `Jonckheere–Terpstra ${qText(best.jtQ)}; ρ ${rhoText(best.rho)}, ${qText(best.rhoQ)}` : `ρ ${rhoText(best.rho)}, ${qText(best.rhoQ)}`;
  const measures = tested.length === 1 ? "the 1 measure read as a trend" : `any of the ${tested.length} measures read as a trend`;
  if (!isClearTrend(best)) return `No clear trend in ${measures}; the strongest is ${withFacts(midSentence(labelOf(best.metric)), facts)}.${unread}`;
  const list = (trs: Trend[]) => trs.map((tr) => withFacts(midSentence(labelOf(tr.metric)), qText(trendQ(tr)))).join(", ");
  const also = tested.slice(1).filter(isClearTrend);
  const not = tested.filter((tr) => !isClearTrend(tr));
  return `Clear ${trendSign(best) > 0 ? "rising" : "falling"} trend in ${withFacts(midSentence(labelOf(best.metric)), facts)}${also.length ? `; also clear in ${list(also)}` : ""}${not.length ? `; not clear in ${list(not)}` : ""}.${unread}`;
}

/** "Penetration constant λ is not tested as a trend: its tests covered only 2 of the 4 groups, as 24 h, 72 h had no value (…)." */
function partialText(trs: readonly Trend[], labelOf: (metric: string) => string): string {
  const names = trs.map((tr) => labelOf(tr.metric));
  const cover = (tr: Trend) => `${orderOf(tr).length} of the ${orderOf(tr).length + (tr.missing?.length ?? 0)} groups`;
  const one = trs.length === 1;
  // the groups left out, and why, said in the headline as in the measure's own line (`coverText`)
  const lost = (tr: Trend) => (tr.missing?.length ? `, as ${tr.missing.join(", ")} had no value${missingWhy(tr)}` : "");
  return `${one ? names[0] : names.join(", ")} ${one ? "is" : "are"} not tested as a trend: ${one ? "its tests" : "their tests"} covered only ${one ? `${cover(trs[0]!)}${lost(trs[0]!)}` : "part of the order"}.`;
}

/**
 * trend_means.csv: per measure, each group's mean ± SEM in its order, each in its colour
 * in the run the table came from (its conditions' `order` and `control`), not its place here; `colour` gives a condition the
 * board's colour (its ramp step in an ordered series: r13 walk-6 M1), else it keeps its series token.
 */
export function trendMeans(t: Table, order: readonly string[] = [], control: string | null = null, colour: (name: string) => string | undefined = () => undefined): { metric: string; rows: DotRow[] }[] {
  const out = new Map<string, DotRow[]>();
  const sorted = [...t.rows].sort((x, y) => (num(t, x, "position") ?? 0) - (num(t, y, "position") ?? 0));
  const groups = [...new Set(sorted.map((r) => str(t, r, "group")))];
  const colours = conditionSeries(groups, control, order);
  for (const r of sorted) {
    const metric = str(t, r, "metric");
    const mean = num(t, r, "mean");
    const sem = num(t, r, "sem");
    const color = colour(str(t, r, "group"));
    const row: DotRow = {
      key: `${metric}-${str(t, r, "group")}`,
      label: `${num(t, r, "position") ?? ""}. ${str(t, r, "group")}`,
      series: colours[groups.indexOf(str(t, r, "group"))],
      ...(color && { color }),
      value: mean,
      low: mean !== null && sem !== null ? mean - sem : null,
      high: mean !== null && sem !== null ? mean + sem : null,
      note: mean === null ? "no values" : `n = ${num(t, r, "n") ?? MISSING}`,
    };
    out.set(metric, [...(out.get(metric) ?? []), row]);
  }
  return [...out].map(([metric, rows]) => ({ metric, rows }));
}

/** A trend chart's means in words, for its accessible name: each group's mean as `text` writes it (the chart's notation, "368 k": r14 walk-6 N4), and its n. */
export const trendMeansText = (rows: readonly DotRow[], text: (v: number) => string = fmtValue): string => rows.map((r) => `${r.label}: ${r.value === null ? (r.note ?? "no value") : `${text(r.value)} (${r.note})`}`).join("; ");

/** A measure's axis title, with its unit. */
export const metricAxis = (metric: string, tool: AnalysisId | null = null) => {
  const info = metricInfo(metric, tool);
  return { title: (info.format === "number" ? labelWithUnit(info.label, info.unit) : info.label), format: info.format };
};

/** A yes/no cell as pandas writes it ("True") or the table reads it back (true). */
const isTrue = (v: string) => v.toLowerCase() === "true";

/** A method (a column of the table agreed on) by the one name every view gives it: its measure's label. */
export const methodName = (column: string, tool: AnalysisId | null = null) => metricInfo(column, tool).label;

/** A ranking's number, as its table shows it: three significant figures, the real minus. */
const rankNumber = (v: number | null) => (v === null ? MISSING : sigText(v));

/** What a ranked method's bias is, by the two readings the table gives: its one-sample t-test at the Bonferroni level
    across the methods (`unbiased` false: significant), and its 95% interval, which is not corrected (it can exclude 0 when
    the corrected test does not). */
export type BiasFinding = "significant" | "ci" | "none";

export function biasFinding(t: Table, r: Scalar[]): BiasFinding {
  if (!isTrue(str(t, r, "unbiased"))) return "significant";
  const [lo, hi] = [num(t, r, "bias_ci_low"), num(t, r, "bias_ci_high")];
  return lo !== null && hi !== null && (lo > 0 || hi < 0) ? "ci" : "none";
}

/** A bias finding in words, as the ranking's table and notes say it. */
export const BIAS_WORDS: Record<BiasFinding, string> = {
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
