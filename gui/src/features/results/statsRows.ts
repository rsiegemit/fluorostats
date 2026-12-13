// The tests and intervals a run wrote, as dot-chart rows: Cliff's δ per measure and
// pair, Stouffer's pooled Z, Scheirer-Ray-Hare H per source, bootstrap intervals and
// the samples a power plan needs. Every value is the table's own.

import type { AnalysisId, Scalar, Table } from "@/api/types";
import { asFinite, belowAlpha, fmtNumber, fmtPercent, MISSING } from "@/lib/format";
import { columnInProse, metricInfo } from "@/lib/metrics";
import type { DotRow, Zone } from "./DotChart";
import { notTested } from "./ContrastsTable";
import { SECONDARY, SIGNIFICANT, deltaText, isSecondary, numText, qText, sigText } from "./board/words";
import { neededText, type SamplesNeeded } from "./commandModel";
import { DELTA_THRESHOLDS, contrastLabel, controlSide, deltaWords, groupOrder, type Contrast, type MetricSpec } from "./summaryModel";
import { CI_WORDS, SEPARATELY } from "@/lib/copy";
import { inMeasures, overallText } from "./board/findings";
import { reasonInWords } from "@/lib/sameValues";

/** The q (BH-adjusted p) below which a test counts as significant, as the tables' words say. */
export { SIGNIFICANT };
export const significant = (q: number | null) => q !== null && belowAlpha(q, SIGNIFICANT);

const col = (t: Table, name: string) => t.columns.indexOf(name);
const text = (v: Scalar | undefined) => (v === null || v === undefined ? "" : String(v));
const at = (t: Table, r: Scalar[], name: string) => (col(t, name) < 0 ? null : asFinite(r[col(t, name)]));
const str = (t: Table, r: Scalar[], name: string) => (col(t, name) < 0 ? "" : text(r[col(t, name)]));

/** The Cliff's δ size zones, shaded darker as the difference grows (small, medium, large), on both sides of 0. */
export const DELTA_ZONES: Zone[] = DELTA_THRESHOLDS.flatMap((from, k) => {
  const to = DELTA_THRESHOLDS[k + 1] ?? 1;
  // faint: the zones are context, the dots are the data
  const opacity = 0.03 + 0.02 * k;
  return [
    { from, to, opacity },
    { from: -to, to: -from, opacity },
  ];
});

/** Whether the tests cover more than one pair of conditions (the pair then names each row). */
export const severalPairs = (tests: readonly Pick<Contrast, "a" | "b">[]) => new Set(tests.map((t) => `${t.a}\u0000${t.b}`)).size > 1;

/** Cliff's δ per measure (and pair): a diamond where q < 0.05, an open dot otherwise; untested rows say why. */
export function effectRows(tests: readonly Contrast[], metrics: readonly MetricSpec[]): DotRow[] {
  const pairs = severalPairs(tests);
  return tests.map((t, i) => ({
    key: `${t.metric}-${t.window}-${t.a}-${t.b}-${i}`,
    label: contrastLabel(t, metrics),
    sub: pairs ? `${t.a} vs ${t.b}` : undefined,
    value: t.p === null ? null : t.delta,
    mark: significant(t.q) ? "filled" : "hollow",
    // a measure tested in its own family says so, as its table row does (r14 walk-3 R13-10)
    note: t.p === null ? notTested(t) : `${deltaWords(t.delta, t.a, t.b, t.q, t.afterRun)}, ${qText(t.q)}${isSecondary(t) ? ` · ${SEPARATELY}` : ""}`,
  }));
}

/** One test in a verdict, read in its table's order (a against b, as its δ is): "Area, 1 lower than 3". */
function testWords(t: Contrast, metrics: readonly MetricSpec[]): string {
  const way = t.delta === null || t.delta === 0 ? null : t.delta > 0 ? "higher" : "lower";
  return `${contrastLabel(t, metrics)}, ${way ? `${t.a} ${way} than ${t.b}` : "no tendency"}`;
}

/** The run's own tests that `ran` repeats, one for each (the same measure and pair, either way round, and the same p); null unless every one is. */
function sameAsOwn(ran: readonly Contrast[], own: readonly Contrast[]): Contrast[] | null {
  const pair = (t: Contrast, o: Contrast) => (t.a === o.a && t.b === o.b) || (t.a === o.b && t.b === o.a);
  const found = ran.map((t) => own.find((o) => o.metric === t.metric && (o.window ?? "") === (t.window ?? "") && pair(t, o) && o.p !== null && t.p !== null && Math.abs(o.p - t.p) <= 1e-9 * Math.max(1, o.p)));
  return found.every((o): o is Contrast => !!o) ? found : null;
}

/**
 * A table's tests answered first, in words: each clear difference (q < 0.05) with the condition
 * that is higher, its Cliff's δ and q; how many are not clear; or, when none is, the closest test.
 * `table`: every test of the table, `tests` among them the ones the answer reads (never a full depth over stacks of
 * different depths): the correction family is the table's, and those left out are said so.
 */
export function testsVerdict(tests: readonly Contrast[], metrics: readonly MetricSpec[], afterRun = false, overall: readonly OverallQ[] = [], own: readonly Contrast[] = [], table: readonly Contrast[] = tests): string {
  const ran = tests.filter((t) => t.q !== null).sort((x, y) => x.q! - y.q!);
  // the tests BH corrected together: every one of the table with a q, read in the answer or not (r14 walk-6 N3)
  const family = Math.max(ran.length, table.filter((t) => t.q !== null).length);
  const unread = family - ran.length;
  // tested rows the answer leaves out are never "could not be tested" above them (r14 walk-6 N2)
  if (ran.length === 0) return unread ? "None of these is answered here: full-depth values do not compare across stacks of different depths (see the table)." : "No comparison could be tested.";
  const notRead = unread ? ` (${unread} of them, ${unread === 1 ? "a full depth" : "full depths"} over stacks of different depths, ${unread === 1 ? "is" : "are"} not read here)` : "";
  // a test chosen after seeing a run's results is not one of its tests: its q is corrected across this run's tests only,
  // unless the run made that very test itself, which is then said (r13 walk-3 L-e)
  const again = afterRun ? sameAsOwn(ran, own) : null;
  const after = again
    ? ` The run tested ${ran.length === 1 ? "it" : "these"} itself${again.every((t) => t.family === SECONDARY) ? " (tested separately)" : ""}, with the same p: this repeats ${ran.length === 1 ? "that test" : "those tests"}.`
    : afterRun
      ? ` ${family === 1 ? "This is a single test" : `These ${family} tests were`} chosen after the run, outside its own tests, so ${family === 1 ? "its q is its p" : `q is corrected across these ${family} only${notRead}`}: read ${ran.length === 1 ? "it" : "them"} as a lead to confirm, not as a finding.`
      : "";
  const clear = ran.filter((t) => significant(t.q));
  const across = overall.filter((o) => o.q !== null);
  const differ = across.filter((o) => significant(o.q));
  const label = (metric: string) => metrics.find((m) => m.column === metric)?.label ?? metricInfo(metric).label;
  // pairs that share the smallest q are counted, one named for them, never one alone as the closest (r15 quant walk N-L7)
  const tied = ran.filter((t) => t.q === ran[0]!.q).length;
  const closest = tied > 1 ? `the closest: ${tied} pairs at ${qText(ran[0]!.q)}, e.g. ${testWords(ran[0]!, metrics)}` : `the closest: ${testWords(ran[0]!, metrics)}, ${qText(ran[0]!.q)}`;
  // no pair resolved, yet the groups differ across all of them: the headline says so first, as the board's does (r9 S3)
  if (clear.length === 0 && differ.length) return `The groups differ overall ${inMeasures(overallWords(differ, label))}, but no single pair can be resolved (every pairwise q ≥ ${SIGNIFICANT}; ${closest}).${after}`;
  const kw = across.length ? ` Kruskal–Wallis across all groups: ${differ.length ? `clear ${inMeasures(differ.map((o) => `${columnInProse(o.metric, label(o.metric))} (${qText(o.q)})`).join(", "))}` : "none clear"}.` : "";
  if (clear.length === 0) return `No clear difference (every q ≥ ${SIGNIFICANT}; ${closest}).${kw}${after}`;
  // δ as the sentence and the table both read it (a against b): "1 lower than 3 (δ −1.00)", never "3 higher than 1 (δ −1.00)"
  const shown = clear.slice(0, VERDICT_TESTS).map((t) => `${testWords(t, metrics)} (Cliff's δ ${deltaText(t.delta)}, ${qText(t.q)})`);
  const more = clear.length > VERDICT_TESTS ? `; and ${clear.length - VERDICT_TESTS} more` : "";
  const rest = ran.length - clear.length;
  const unclear = rest ? ` Not clear: ${rest} other comparison${rest === 1 ? "" : "s"} (q ≥ ${SIGNIFICANT}).` : "";
  return `${afterRun ? `Below q ${SIGNIFICANT}` : "Clear"}: ${shown.join("; ")}${more}.${unclear}${kw}${after}`;
}

/** A measure's test across all groups (Kruskal–Wallis, the run's omnibus.csv): its column and q. */
export interface OverallQ {
  metric: string;
  q: number | null;
}

/** "area (Kruskal–Wallis q = 0.004)", "NN distance and nucleus volume CV (Kruskal–Wallis, largest q 0.029)": named and worded as the board's headline (`overallText`, r13 walk-4 N5). */
const overallWords = (differ: readonly OverallQ[], label: (metric: string) => string) => overallText(differ.map((o) => ({ label: label(o.metric), column: o.metric, q: o.q })));

/** The measures and q of an omnibus.csv (`stats_omnibus.omnibus_table`): empty for any other table. */
export function overallQs(t: Table | null | undefined): OverallQ[] {
  if (!t || col(t, "metric") < 0 || col(t, "q") < 0) return [];
  return t.rows.map((r) => ({ metric: str(t, r, "metric"), q: at(t, r, "q") }));
}

/**
 * A table of rows answered first: the rows that are clear — a filled mark (q < 0.05) for
 * `by` "q", an interval that leaves out `reference` for "interval" — and how many are not.
 */
export function rowsVerdict(rows: readonly DotRow[], by: "q" | "interval", reference = 0): string {
  if (rows.length === 0) return "";
  const clear = rows.filter((r) => (by === "q" ? r.mark === "filled" : typeof r.low === "number" && typeof r.high === "number" && (r.low > reference || r.high < reference)));
  const rule = by === "q" ? `q < ${SIGNIFICANT}` : `${CI_WORDS} interval leaves out ${reference}`;
  if (clear.length === 0) return by === "q" ? `None is clear (q ≥ ${SIGNIFICANT} for every row).` : `None is clear (every ${CI_WORDS} interval holds ${reference}).`;
  const names = clear.slice(0, VERDICT_TESTS).map((r) => `${r.label}${r.sub ? ` ${r.sub}` : ""}`);
  const more = clear.length > VERDICT_TESTS ? `; and ${clear.length - VERDICT_TESTS} more` : "";
  const rest = rows.length - clear.length;
  return `Clear (${rule}): ${names.join("; ")}${more}.${rest ? ` Not clear: ${rest} other${rest === 1 ? "" : "s"}.` : ""}`;
}

/** The clear differences a verdict names before "and N more". */
const VERDICT_TESTS = 3;

const SOURCE_WORDS = (source: string) => (source.includes(":") ? `${source.split(":").join(" and ")} together (interaction)` : `by ${source}`);

/**
 * stouffer.csv (Z per measure and pair) or scheirer_ray_hare.csv (H per measure and
 * source) as rows: a diamond where q < 0.05, an open dot otherwise, p and q in words.
 */
export function statisticRows(t: Table, kind: "stouffer" | "srh", tool: AnalysisId | null = null): DotRow[] {
  return t.rows.map((r, i) => {
    const q = at(t, r, "q");
    const sub = kind === "srh" ? SOURCE_WORDS(str(t, r, "source")) : `${str(t, r, "group_a")} vs ${str(t, r, "group_b")}`;
    return {
      key: `${str(t, r, "metric")}-${i}`,
      label: metricInfo(str(t, r, "metric"), tool).label,
      sub,
      value: at(t, r, kind === "srh" ? "H" : "z"),
      mark: significant(q) ? "filled" : "hollow",
      note: `${qText(at(t, r, "p"), "p")}, ${qText(q)}`,
    };
  });
}

const level = (t: Table) => {
  const ci = t.rows.length ? at(t, t.rows[0]!, "ci") : null;
  // a confidence level as "95% CI" says it, never "95 %"
  return ci === null ? "" : `${fmtNumber(ci * 100, 0)}%`;
};

/** bootstrap_fold_change.csv: median(B) ÷ median(A) per measure and pair, with its bootstrap interval. */
/** A fold change in `sigText`'s three significant figures ("2.25×", "0.787×"), "—" for none. */
const foldText = (v: number | null) => (v === null ? MISSING : `${sigText(v, true)}×`);

export function foldRows(t: Table, tool: AnalysisId | null = null): DotRow[] {
  const ci = level(t);
  return t.rows.map((r, i) => {
    const [lo, hi] = [at(t, r, "ci_low"), at(t, r, "ci_high")];
    return {
      key: `${str(t, r, "metric")}-${i}`,
      label: metricInfo(str(t, r, "metric"), tool).label,
      sub: `${str(t, r, "group_b")} ÷ ${str(t, r, "group_a")}`,
      value: at(t, r, "fold_change_median"),
      low: lo,
      high: hi,
      // three significant figures with their trailing zeros, as the table and every other value: one precision for a
      // fold and its interval ("0.787× (0.563× to 1.30×)", never 0.79 beside 1.30) (r13 corr L7, r14 paper L13)
      note: `${foldText(at(t, r, "fold_change_median"))} (${ci} interval ${foldText(lo)} to ${foldText(hi)})`,
    };
  });
}

/** bootstrap_mean.csv: per measure, each group's mean with its bootstrap interval, one row per group (coloured by group). */
export function meanForests(t: Table, order: readonly string[] = []): { metric: string; rows: DotRow[] }[] {
  const groups = groupOrder(t.rows.map((r) => str(t, r, "group")), order);
  const metrics = groupOrder(t.rows.map((r) => str(t, r, "metric")));
  return metrics.map((metric) => ({
    metric,
    rows: t.rows
      .filter((r) => str(t, r, "metric") === metric)
      .map((r) => {
        const [lo, hi] = [at(t, r, "ci_low"), at(t, r, "ci_high")];
        return {
          key: `${metric}-${str(t, r, "group")}`,
          label: str(t, r, "group"),
          series: groups.indexOf(str(t, r, "group")),
          value: at(t, r, "mean"),
          low: lo,
          high: hi,
          // the interval at the table's own precision (three significant figures), never "0.003 to 0.004" (supp 4)
          note: `n = ${fmtNumber(at(t, r, "n"), 0)}; ${numText(lo)} to ${numText(hi)}`,
        };
      }),
  }));
}

/** power_summary.csv: samples needed per measure and pair; where no planned size reached the target, an open dot at the largest tried. */
export function neededRows(rows: readonly SamplesNeeded[]): DotRow[] {
  const pairs = new Set(rows.map((r) => r.pair)).size > 1;
  return rows.map((r) => ({
    key: `${r.metric}-${r.pair}`,
    label: metricInfo(r.metric).label,
    sub: pairs ? r.pair : undefined,
    value: r.needed ?? r.maxN,
    mark: r.needed === null ? "hollow" : "filled",
    note: r.needed !== null ? neededText(r) : `${neededText(r)} (power ${fmtPercent(r.powerAtMax, 0)} there)`,
  }));
}

/** One Welch test, read treated against control: the difference of the means with its 95% interval, t and df. */
export interface WelchEffect {
  metric: string;
  a: string;
  b: string;
  difference: number | null;
  low: number | null;
  high: number | null;
  t: number | null;
  df: number | null;
  q: number | null;
  reason: string;
}

/** welch.csv as effects, each pair read treated against control (`controlSide`): a pair written the other way has its difference, interval and t negated. */
export function welchEffects(t: Table, order: readonly string[] = [], control: string | null = null): WelchEffect[] {
  const before = controlSide(order, control);
  const neg = (v: number | null) => (v === null ? null : -v || 0);
  return t.rows.map((r) => {
    const e = { metric: str(t, r, "metric"), a: str(t, r, "group_a"), b: str(t, r, "group_b"), difference: at(t, r, "mean_difference"), low: at(t, r, "ci_low"), high: at(t, r, "ci_high"), t: at(t, r, "statistic"), df: at(t, r, "df"), q: at(t, r, "q"), reason: reasonInWords(str(t, r, "reason"), str(t, r, "metric")) };
    return before(e.a, e.b) ? { ...e, a: e.b, b: e.a, difference: neg(e.difference), low: neg(e.high), high: neg(e.low), t: neg(e.t) } : e;
  });
}

/** "Area fraction: Treated − Control 0.21 (95% CI 0.08 to 0.34), t = 3.9, df = 5.2, q = 0.02", or why it was not tested. */
export function welchText(e: WelchEffect, unit = "", scale = 1): string {
  if (e.difference === null) return `${e.a} − ${e.b}: not tested${e.reason ? ` (${e.reason})` : ""}`;
  const u = unit ? ` ${unit}` : "";
  const v = (x: number) => sigText(x * scale);
  const ci = e.low !== null && e.high !== null ? ` (${CI_WORDS} CI ${v(e.low)} to ${v(e.high)}${u})` : "";
  const td = e.t !== null && e.df !== null ? `, t = ${sigText(e.t)}, df = ${sigText(e.df)}` : "";
  return `${e.a} − ${e.b} ${v(e.difference)}${u}${ci}${td}, ${qText(e.q)}`;
}

/** Per measure, each pair's difference of the means with its 95% interval: filled where q < 0.05. */
export function welchForests(effects: readonly WelchEffect[]): { metric: string; rows: DotRow[] }[] {
  return groupOrder(effects.map((e) => e.metric)).map((metric) => ({
    metric,
    rows: effects
      .filter((e) => e.metric === metric)
      .map((e, i) => ({
        key: `${metric}-${e.a}-${e.b}-${i}`,
        label: `${e.a} − ${e.b}`,
        value: e.difference,
        low: e.low,
        high: e.high,
        mark: significant(e.q) ? "filled" : "hollow",
        note: e.difference === null ? `not tested${e.reason ? ` (${e.reason})` : ""}` : `${qText(e.q)}; t = ${e.t === null ? MISSING : sigText(e.t)}, df = ${e.df === null ? MISSING : sigText(e.df)}`,
      })),
  }));
}

/** The Welch tests answered first: each clear difference of the means (q < 0.05) with its interval, else that none is. */
export function welchVerdict(effects: readonly WelchEffect[], tool: AnalysisId | null = null): string {
  const ran = effects.filter((e) => e.q !== null).sort((x, y) => x.q! - y.q!);
  if (ran.length === 0) return "No pair could be tested.";
  const clear = ran.filter((e) => significant(e.q));
  const words = (e: WelchEffect) => {
    const info = metricInfo(e.metric, tool);
    // a share's difference in percentage points
    const percent = info.format === "percent";
    return `${info.label}: means differ by ${welchText(e, percent ? "percentage points" : (info.unit ?? ""), percent ? 100 : 1)}`;
  };
  if (clear.length === 0) return `No clear difference of the means (every q ≥ ${SIGNIFICANT}; the closest: ${words(ran[0]!)}).`;
  const rest = ran.length - clear.length;
  return `${clear.slice(0, VERDICT_TESTS).map(words).join("; ")}${clear.length > VERDICT_TESTS ? `; and ${clear.length - VERDICT_TESTS} more` : ""}.${rest ? ` Not clear: ${rest} other${rest === 1 ? "" : "s"} (q ≥ ${SIGNIFICANT}).` : ""}`;
}
