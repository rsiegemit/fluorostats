// The tests and intervals a run wrote, as dot-chart rows: Cliff's δ per measure and
// pair, Stouffer's pooled Z, Scheirer-Ray-Hare H per source, bootstrap intervals and
// the samples a power plan needs. Every value is the table's own.

import type { Scalar, Table } from "@/api/types";
import { asFinite, fmtFold, fmtNumber, fmtPercent } from "@/lib/format";
import { metricInfo } from "@/lib/metrics";
import type { DotRow, Zone } from "./DotChart";
import { notTested } from "./ContrastsTable";
import { SIGNIFICANT, deltaText, qText } from "./board/words";
import { neededText, type SamplesNeeded } from "./commandModel";
import { DELTA_THRESHOLDS, contrastLabel, deltaWords, groupOrder, type Contrast, type MetricSpec } from "./summaryModel";

/** The q (BH-adjusted p) below which a test counts as significant, as the tables' words say. */
export { SIGNIFICANT };
export const significant = (q: number | null) => q !== null && q < SIGNIFICANT;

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
    note: t.p === null ? notTested(t) : `${deltaWords(t.delta, t.a, t.b)}, ${qText(t.q)}`,
  }));
}

/** One test in a verdict: "Area, 3 higher than 1 (Cliff's δ −1.00, q = 0.043)". */
function testWords(t: Contrast, metrics: readonly MetricSpec[]): string {
  const hi = t.delta === null || t.delta === 0 ? null : t.delta > 0 ? [t.a, t.b] : [t.b, t.a];
  return `${contrastLabel(t, metrics)}, ${hi ? `${hi[0]} higher than ${hi[1]}` : "no tendency"}`;
}

/**
 * A table's tests answered first, in words: each clear difference (q < 0.05) with the condition
 * that is higher, its Cliff's δ and q; how many are not clear; or, when none is, the closest test.
 */
export function testsVerdict(tests: readonly Contrast[], metrics: readonly MetricSpec[]): string {
  const ran = tests.filter((t) => t.q !== null).sort((x, y) => x.q! - y.q!);
  if (ran.length === 0) return "No comparison could be tested.";
  const clear = ran.filter((t) => significant(t.q));
  if (clear.length === 0) return `No clear difference (every q ≥ ${SIGNIFICANT}; the closest: ${testWords(ran[0]!, metrics)}, ${qText(ran[0]!.q)}).`;
  const shown = clear.slice(0, VERDICT_TESTS).map((t) => `${testWords(t, metrics)} (Cliff's δ ${deltaText(t.delta)}, ${qText(t.q)})`);
  const more = clear.length > VERDICT_TESTS ? `; and ${clear.length - VERDICT_TESTS} more` : "";
  const rest = ran.length - clear.length;
  const unclear = rest ? ` Not clear: ${rest} other comparison${rest === 1 ? "" : "s"} (q ≥ ${SIGNIFICANT}).` : "";
  return `Clear: ${shown.join("; ")}${more}.${unclear}`;
}

/**
 * A table of rows answered first: the rows that are clear — a filled mark (q < 0.05) for
 * `by` "q", an interval that leaves out `reference` for "interval" — and how many are not.
 */
export function rowsVerdict(rows: readonly DotRow[], by: "q" | "interval", reference = 0): string {
  if (rows.length === 0) return "";
  const clear = rows.filter((r) => (by === "q" ? r.mark === "filled" : typeof r.low === "number" && typeof r.high === "number" && (r.low > reference || r.high < reference)));
  const rule = by === "q" ? `q < ${SIGNIFICANT}` : `95% interval leaves out ${reference}`;
  if (clear.length === 0) return by === "q" ? `None is clear (q ≥ ${SIGNIFICANT} for every row).` : `None is clear (every 95% interval holds ${reference}).`;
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
export function statisticRows(t: Table, kind: "stouffer" | "srh"): DotRow[] {
  return t.rows.map((r, i) => {
    const q = at(t, r, "q");
    const sub = kind === "srh" ? SOURCE_WORDS(str(t, r, "source")) : `${str(t, r, "group_a")} vs ${str(t, r, "group_b")}`;
    return {
      key: `${str(t, r, "metric")}-${i}`,
      label: metricInfo(str(t, r, "metric")).label,
      sub,
      value: at(t, r, kind === "srh" ? "H" : "z"),
      mark: significant(q) ? "filled" : "hollow",
      note: `${qText(at(t, r, "p"), "p")}, ${qText(q)}`,
    };
  });
}

const level = (t: Table) => {
  const ci = t.rows.length ? at(t, t.rows[0]!, "ci") : null;
  return ci === null ? "" : `${fmtNumber(ci * 100, 0)} %`;
};

/** bootstrap_fold_change.csv: median(B) ÷ median(A) per measure and pair, with its bootstrap interval. */
export function foldRows(t: Table): DotRow[] {
  const ci = level(t);
  return t.rows.map((r, i) => {
    const [lo, hi] = [at(t, r, "ci_low"), at(t, r, "ci_high")];
    return {
      key: `${str(t, r, "metric")}-${i}`,
      label: metricInfo(str(t, r, "metric")).label,
      sub: `${str(t, r, "group_b")} ÷ ${str(t, r, "group_a")}`,
      value: at(t, r, "fold_change_median"),
      low: lo,
      high: hi,
      note: `${fmtFold(at(t, r, "fold_change_median"))} (${ci} interval ${fmtFold(lo)} to ${fmtFold(hi)})`,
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
          note: `n = ${fmtNumber(at(t, r, "n"), 0)}; ${fmtNumber(lo)} to ${fmtNumber(hi)}`,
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
