// The Methods sentences of a command run on a table or a stack (Compare groups, a trend, agreement, scoring a
// segmentation, sample size, joining tables, a figure, a projection): what its record (run_config.json) states.

import { asFinite, basename, sig3, upperFirst } from "./format";
import { fallbackSentence, list, versionPhrase } from "./methods";
import { conditionName, inProse, metricInfo } from "./metrics";
import { str, type Obj, type RecordView } from "./record";
import { columnLabel } from "@/features/results/columnNames";
import { pyG } from "./windows";
import { CI_WORDS } from "@/lib/copy";
import { ORDER_SEP } from "@/features/results/trendOrder";

/** The most groups a sentence names one by one. */
const MAX_NAMED = 8;

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
/** The measures in prose; three or more names with commas of their own ("normalised AUC, 0–100 µm") are kept apart by
    semicolons, two by "and" alone (r15 paper N22). */
const measureWords = (v: unknown) => {
  const names = strs(v).map((c) => inProse(metricInfo(c).label));
  return names.some((n) => n.includes(",")) && names.length > 2 ? `${names.slice(0, -1).join("; ")}; and ${names[names.length - 1]}` : list(names);
};
const fileWord = (v: unknown) => (str(v) ? `“${basename(str(v)!)}”` : "a table");

/** A yes/no cell as a filter compares it ("1", "True") in words; any other value as written. */
const valueWords = (v: string) => (/^(1|true)$/i.test(v) ? "yes" : /^(0|false)$/i.test(v) ? "no" : v);

/** A row filter as the command line takes it ("role=primary", "group!=Blank") in words: “Sample or extra field” is “primary”. */
function filterWords(spec: string): string {
  const [column, value] = [spec.slice(0, spec.indexOf("=")), spec.slice(spec.indexOf("=") + 1)];
  const differs = column.endsWith("!");
  return `“${columnLabel(column.replace(/!$/, ""), null)}” ${differs ? "is not" : "is"} “${valueWords(value)}”`;
}

/** One measure's filter ("lambda_um:lambda_fit_ok=1") in words: on the measure's accepted values when the column is its
    validity column, else the measure only where the filter holds. */
function measureFilterWords(spec: string): string {
  const [metric, rest] = [spec.slice(0, spec.indexOf(":")), spec.slice(spec.indexOf(":") + 1)];
  const info = metricInfo(metric);
  const valid = info.validWhen && rest.replace(/=.*$/, "") === info.validWhen && valueWords(rest.replace(/^[^=]*=/, "")) === "yes";
  return valid ? `${inProse(info.label)} on its accepted values alone` : `${inProse(info.label)} only where ${filterWords(rest)}`;
}

/** The rows a table command kept: how many, by which column's groups, and the filters it applied, in words. */
function rowsPhrase(c: Obj): string {
  const n = asFinite(c.rows_used);
  const groups = strs(c.groups);
  const where = strs(c.where).filter((w) => w.includes("="));
  const each = strs(c.measure_where).filter((w) => w.includes(":") && w.includes("="));
  return [
    n !== null ? `${n} ${n === 1 ? "row" : "rows"}` : "",
    // a long list of groups is counted: each named would bury the sentence
    // counted before the column, never in a parenthesis inside the sentence's own ("(30 groups))", r14 walk-4)
    str(c.group) && groups.length ? `${groups.length > MAX_NAMED ? `${groups.length} ` : ""}groups from the column “${columnLabel(str(c.group)!, null)}”${groups.length > MAX_NAMED ? "" : `: ${list(groups.map(conditionName))}`}` : "",
    where.length ? `rows kept where ${list(where.map(filterWords))}` : "",
    each.length ? list(each.map(measureFilterWords)) : "",
  ]
    .filter(Boolean)
    .join("; ");
}

/** How many measures of each trend family a stats run tested (`table_stats.trend`: the main measures, and those of
    `secondary` in a family of their own), leaving out those it could not test (`untested`, from its results). */
function trendFamilies(c: Obj, untested: readonly string[]): { main: number; apart: number } {
  const metrics = strs(c.metrics).filter((m) => !untested.includes(m));
  const apart = metrics.filter((m) => strs(c.secondary).includes(m)).length;
  return { main: metrics.length - apart, apart };
}

/** How a trend's q stands to its p: Benjamini–Hochberg across the main measures when there are two or more, else
    a single test, never corrected (trend.csv's "none (single test; q = p)") (r14 paper T1). */
function trendCorrectionWords(c: Obj, untested: readonly string[]): string {
  const { main, apart } = trendFamilies(c, untested);
  if (main >= 2) return "each corrected across the measures (Benjamini–Hochberg)";
  return apart ? "each a single test in its family, so not corrected (q = p)" : "a single test, so not corrected (q = p)";
}

/** The analyses of `fluorostats stats` (`table_stats.ANALYSES`) in Methods' words. */
function statsAnalysisWords(name: string, c: Obj, untested: readonly string[] = []): string {
  const order = strs(c.order);
  const boots = asFinite(c.n_boot);
  switch (name) {
    case "pairs":
      return "two-sided Mann–Whitney U tests between every pair of groups with Cliff's δ as the effect size, Benjamini–Hochberg false-discovery-rate correction across every measure and pair";
    case "omnibus":
      return "a Kruskal–Wallis test of each measure across all the groups at once (exact or seeded permutation p; the χ² approximation only above 50 values with at least 5 in every group), Benjamini–Hochberg-corrected across the measures";
    case "welch":
      return `Welch's t-tests (parametric) of the difference of the means, with its ${CI_WORDS} confidence interval`;
    case "stratified":
      return `Mann–Whitney U tests within each stratum of ${list(strs(c.strata).map((s) => `“${s}”`)) || "the strata"}, corrected across strata, measures and pairs, and pooled across strata by Stouffer's Z`;
    case "srh":
      return `a Scheirer–Ray–Hare two-way analysis of variance on ranks of the groups and ${str(c.factor) ? `“${str(c.factor)}”` : "a second factor"}`;
    case "bootstrap":
      return `percentile-bootstrap ${CI_WORDS} intervals${boots !== null ? ` (${boots} resamples${asFinite(c.seed) !== null ? `, seed ${asFinite(c.seed)}` : ""})` : ""} of the ratio of the groups' medians and of each group's mean`;
    case "trend":
      return `a trend along ${order.length > MAX_NAMED ? `the order of the ${order.length} groups given` : `the order ${order.length ? order.join(ORDER_SEP) : "given"}`}, by Spearman's ρ and the Jonckheere–Terpstra test (two-sided, exact permutation p with ties included where the design allows, else a seeded permutation), ${trendCorrectionWords(c, untested)}`;
    default:
      return name;
  }
}

/** The analyses a stats run made: those it was asked for, and the Kruskal–Wallis test the pairs analysis adds with three or more groups (`table_stats.ANALYSES`). */
function statsAnalyses(c: Obj): string[] {
  const asked = strs(c.analyses);
  const groups = strs(c.groups).length;
  return asked.includes("pairs") && !asked.includes("omnibus") && groups >= 3 ? [...asked.slice(0, asked.indexOf("pairs") + 1), "omnibus", ...asked.slice(asked.indexOf("pairs") + 1)] : asked;
}

/** A measure a stats run asked for but did not test (its results' reason, as trend.csv gives it; "" when none). */
export interface Refused {
  metric: string;
  reason: string;
}

/**
 * The measures a run did not test, read from its results: "Penetration constant λ was not tested: <why>." for one;
 * "Not tested: A (why) and B." for several. "" when it tested every one.
 */
export function refusedSentence(refused: readonly Refused[]): string {
  const name = (m: string) => inProse(metricInfo(m).label);
  if (!refused.length) return "";
  if (refused.length === 1) {
    const [{ metric, reason }] = refused as [Refused];
    const said = name(metric);
    // one colon to a sentence: a reason's own ("… groups: not a trend") reads as a comma after it (r13 corr L15)
    return `${upperFirst(said)} was not tested${reason ? `: ${reason.replace(/: /g, ", ")}` : ""}.`;
  }
  return `Not tested: ${list(refused.map((r) => `${name(r.metric)}${r.reason ? ` (${r.reason})` : ""}`))}.`;
}

/**
 * The Methods sentences of a command run on a table or a stack (Compare groups, trend, agreement, scoring a segmentation,
 * sample size, joining tables, a figure, a projection): what its record states, never "images were analysed".
 */
export function commandSentences(r: RecordView, c: Obj, untested: readonly string[] = []): string[] {
  const v = versionPhrase(r);
  const rows = rowsPhrase(c);
  const from = `${fileWord(c.table)}${rows ? ` (${rows})` : ""}`;
  switch (r.tool) {
    case "stats": {
      // the measures the run it came from tested in a family of their own, corrected apart here too (`--secondary`)
      const apart = strs(c.secondary);
      const said = measureWords(apart);
      // a trend alone tests a lone measure once in its family: tested apart, never "corrected" (r14 paper T1)
      const single = statsAnalyses(c).every((a) => a === "trend") && trendFamilies(c, untested).apart === 1;
      const own = apart.length ? ` ${upperFirst(said)} ${apart.length === 1 ? "was" : "were"} ${single ? "tested" : "corrected"} in a family of ${apart.length === 1 ? "its" : "their"} own, apart from the other measures, as in the run the table came from.` : "";
      return [`Statistics were computed with ${v} on the table ${from}${strs(c.metrics).length ? ` for ${measureWords(c.metrics)}` : ""}: ${list(statsAnalyses(c).map((a) => statsAnalysisWords(a, c, untested)))}.${own}`];
    }
    case "agreement": {
      const ci = asFinite(c.ci);
      const level = ci !== null ? `${pyG(ci * 100)}%` : "";
      return [
        `Agreement between ${str(c.a) ? `“${str(c.a)}”` : "two methods"} and ${str(c.b) ? `“${str(c.b)}”` : "a second"} was measured with ${v} on the table ${from}: the Bland–Altman bias and limits of agreement, Lin's concordance correlation coefficient, the intraclass correlation and Pearson's and Spearman's correlations${level ? `, each with its ${level} confidence interval` : ""}${str(c.by) ? `, over all rows and within each “${str(c.by)}”` : ""}.`,
      ];
    }
    case "validate": {
      const iou = asFinite(c.iou);
      return [
        `The segmentation ${fileWord(c.pred)} was scored against the ground truth ${fileWord(c.truth)} with ${v}: the overlap of the foreground (Dice) and, with objects matched${iou !== null ? ` at an intersection over union of at least ${pyG(iou)}` : ""}, precision, recall and F1, and the mean average precision over intersection-over-union thresholds from 0.5 to 0.9.`,
      ];
    }
    case "power": {
      const ns = str(c.ns);
      const alpha = asFinite(c.alpha);
      const target = asFinite(c.target);
      const boots = asFinite(c.n_boot);
      return [
        `Sample size was estimated with ${v} by resampling the table ${from}${str(c.reference) ? `, against the reference group “${str(c.reference)}”` : ""}${strs(c.metrics).length ? `, for ${measureWords(c.metrics)}` : ""}: the power (the share of resampled experiments in which a two-sided Mann–Whitney U test gave p below ${alpha !== null ? String(sig3(alpha)) : "α"}${c.fdr === true ? " after Benjamini–Hochberg correction across the measures" : ""}) at ${ns ? `n = ${ns.split(",").join(", ")}` : "each n"} per group${boots !== null ? `, from ${boots} resamples` : ""}${target !== null ? `, read against a target of ${pyG(target * 100)}%` : ""}.`,
      ];
    }
    case "join": {
      const matched = asFinite(c.rows_matched);
      const unmatched = asFinite(c.rows_unmatched);
      return [`The table ${fileWord(c.table)} was joined row by row with ${fileWord(c.other)} with ${v}${matched !== null ? ` (${matched} rows matched${unmatched !== null ? `, ${unmatched} not` : ""})` : ""}.`];
    }
    case "figure":
      return [`The figure${str(c.kind) ? ` (${str(c.kind)})` : ""} was drawn with ${v} from the table ${fileWord(c.table)}.`];
    case "project":
    case "render":
      return [`The ${r.tool === "render" ? "3D rendering" : "projection"} of the stack ${fileWord(c.stack)} was drawn with ${v}.`];
    default:
      return [fallbackSentence(r)];
  }
}
