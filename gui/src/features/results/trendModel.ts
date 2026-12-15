// A trend across ordered groups (trend.csv, trend_means.csv), read for its Results views, and the stats run's
// note on values beyond the depths sampled. Pure functions; every number is the table's own.

import { orderOf } from "@/lib/trendOrder";
import { type Table } from "@/api/types";
import { conditionSeries } from "@/lib/color";
import { fmtValue, upperFirst, MISSING, realMinus, isClear } from "@/lib/format";
import { columnInProse, metricInfo } from "@/lib/metrics";
import { deltaText, qText, withFacts, rhoText } from "./board/words";
import type { DotRow } from "./DotChart";
import { trendMinGroups } from "@/lib/trendMin";
import { reasonInWords } from "@/lib/sameValues";
import { isAux, num, str } from "./tableCells";
import { signed } from "./estimates";

/** The measures of a stats run's source table whose values may lie beyond the depths sampled, by their censoring column. */
const CENSORED_BY: Record<string, string> = { lambda_um: "lambda_censored" };

/** How many samples of the source table `t` have a value beyond the depths sampled (right-censored, so no value) for one of
    the measures a stats run tested (`metrics`, its run_config's); 0 when none of them can be censored. */
export function censoredSamples(t: Table, metrics: unknown): number {
  const tested = Array.isArray(metrics) ? metrics.map(String) : [];
  const columns = tested.flatMap((m) => (CENSORED_BY[m] ? [t.columns.indexOf(CENSORED_BY[m]!)] : [])).filter((i) => i >= 0);
  return t.rows.filter((r) => !isAux(t, r) && columns.some((i) => r[i] === "above")).length;
}

/** The note on a stats run whose λ values lie beyond the depths sampled in `n` samples: left out of its tests and trends;
    `notTested`: why its λ trend was not tested (its trend.csv row's reason), said instead. */
export const censoredNote = (n: number, notTested?: string) =>
  notTested
    ? `λ lies beyond the depths sampled in ${n} ${n === 1 ? "sample" : "samples"} of the table (right-censored), and λ was not tested as a trend (${notTested}). Compare the AUC, which is not censored.`
    : `In ${n} ${n === 1 ? "sample" : "samples"} of the table, λ lies beyond the depths sampled (right-censored), so ${n === 1 ? "it has" : "they have"} no λ. The λ tests and trends here use the other samples only. Their means are biased low, so do not rely on a λ ranking or trend. Compare the AUC, which is not censored.`;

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
  const jt = `Jonckheere–Terpstra J ${signed(tr.j)} (z ${tr.z === null ? MISSING : realMinus(fmtValue(tr.z, 2))}), ${qText(tr.jtP, "p")}`; // z at two decimals in every row, never "z 1" beside "z 1.22" (r15 ood L3)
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
  const noun = columnInProse(tr.metric, label);
  if (!isClear(q) || sign === 0) return `No clear trend ${/^in\b/i.test(noun) ? "" : "in "}${noun} along the order (${facts}).`;
  return `${upperFirst(noun)} ${sign > 0 ? "rises" : "falls"} along the order: a clear trend (${facts}).`;
}

/** A measure named mid-sentence: in prose, and a name in Title Case (every word capitalised, as a table's column may be:
    "Nucleus Volume CV") in sentence case ("nucleus volume CV"); a word in capitals stays. */
function midSentence(column: string, label: string): string {
  const words = label.match(/\p{L}+/gu) ?? [];
  const titled = words.filter((w) => /^\p{Lu}\p{Ll}+$/u.test(w));
  const title = titled.length >= 2 && words.every((w) => /^\p{Lu}/u.test(w));
  // a user's own column of another case is named as it is shown (`columnInProse`)
  return title ? label.replace(/\p{L}+/gu, (w) => (/^\p{Lu}\p{Ll}+$/u.test(w) ? w.toLowerCase() : w)) : columnInProse(column, label);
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
  if (!isClearTrend(best)) return `No clear trend in ${measures}; the strongest is ${withFacts(midSentence(best.metric, labelOf(best.metric)), facts)}.${unread}`;
  const list = (trs: Trend[]) => trs.map((tr) => withFacts(upperFirst(midSentence(tr.metric, labelOf(tr.metric))), qText(trendQ(tr)))).join(", ");
  const also = tested.slice(1).filter(isClearTrend);
  const not = tested.filter((tr) => !isClearTrend(tr));
  return `Clear ${trendSign(best) > 0 ? "rising" : "falling"} trend in ${withFacts(midSentence(best.metric, labelOf(best.metric)), facts)}${also.length ? `; also clear in ${list(also)}` : ""}${not.length ? `; not clear in ${list(not)}` : ""}.${unread}`;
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
