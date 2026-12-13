// The numbers a result's sentences quote, in one style: a thin no-break space before
// units, the real minus, p and q to two significant figures, Cliff's δ signed to two
// decimals. And the lookups the sentences share: a measure's tests, a pair's test.

import { ALPHA, SINGLE_TEST } from "@/lib/copy";
import { SECONDARY } from "@/lib/families";
import { P_SCI_BELOW, belowAlpha, fmtSig, fmtStat, fmtValue, isFiniteNumber, sciText, sig3, MISSING } from "@/lib/format";
import { inProse, metricInfo } from "@/lib/metrics";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";

/** Between a value and its unit: a no-break space (U+00A0), one everywhere. */
const THIN = "\u00a0";
const MINUS = "−";

const minus = (text: string) => text.replace(/^-/, MINUS);

/** A condition's name as a sentence says it: a name that is only a number ("2", "1.5 %") reads as "condition 2", never "Every 2 sample". */
export const said = (name: string) => (/^[\s\p{Nd}.,%+−-]+$/u.test(name) && /\p{Nd}/u.test(name) ? `condition ${name.trim()}` : name);
/** A sentence opening on `said` words: "Condition 2 is higher…"; a name of letters stays as the user wrote it. */
export const capitalFirst = (text: string) => text.replace(/^condition /, "Condition ");
/** `said` at the start of a sentence. */
export const saidFirst = (name: string) => capitalFirst(said(name));

/** The one number style for a measured value (lib/format `fmtSig`): three significant figures, "368,000" never "1.15 M" beside full numbers; `measured`: whole numbers too. */
export const sigText = (v: number, measured = false): string => fmtSig(v, undefined, !measured);

/**
 * Mann–Whitney U as the statistic is: a count of pairs, a whole number, or a half when samples
 * tie ("2", "2.5", "1,250"), never "2.00"; a value that is neither (a table written elsewhere) in
 * `sigText`'s style.
 */
export function uText(u: number): string {
  if (!Number.isInteger(2 * u)) return sigText(u);
  return minus(new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 1, useGrouping: Math.abs(u) >= 1000 }).format(u));
}

/** `sigText`, or "—" for a missing value. */
export const numText = (v: number | null | undefined): string => (isFiniteNumber(v) ? sigText(v) : MISSING);

/** A measured value in its measure's format: "309", "15.0 %", "1.68 ×", "36.5 µm". */
export function valueText(v: number | null, metric: Pick<MetricSpec, "format" | "unit">): string {
  if (!isFiniteNumber(v)) return MISSING;
  // a measure with a unit is never a count: its whole values are rounded as any other (r13 walk-6 M6)
  return withUnitText(sigText(metric.format === "percent" ? v * 100 : v, !!metric.unit), metric);
}

/** A mean in its measure's format, as `valueText` but never kept whole as a count is: "216,000" beside "210,000" (r13 corr L6). */
export function meanText(v: number | null, metric: Pick<MetricSpec, "format" | "unit">, decimals?: number): string {
  if (!isFiniteNumber(v)) return MISSING;
  return withUnitText(fmtSig(metric.format === "percent" ? v * 100 : v, decimals, false), metric);
}

/** A number already written in its measure's scale (a share as 0–100) followed by the measure's unit: "15.0 %", "36.5 µm". */
export function withUnitText(n: string, metric: Pick<MetricSpec, "format" | "unit">): string {
  if (metric.format === "percent") return `${n}${THIN}%`;
  if (metric.format === "fold") return `${n}${THIN}×`;
  // a unit of several words ("a.u. × µm") never breaks across lines, nor from its value
  return metric.unit ? `${n}${THIN}${metric.unit.replace(/ /g, "\u00a0")}` : n;
}

/** A sample's name without its condition's, which the row already gives: "Gel B 1% dextran 1" of Gel B 1% → "dextran 1";
    one rule whatever joins a number to it, the number as the Experiment's captions give it: "12 h (1)" and "4h_1" → "1"
    (r15 walk-6 P15). */
export function sampleName(label: string, group: string): string {
  // after a space anything; after "_" or "-" a number only ("Gel-like 1" of Gel is no Gel sample "like 1")
  const joined = label.startsWith(group) ? /^(?: +(.+)|[_-]+(\(?\d.*))$/.exec(label.slice(group.length)) : null;
  const rest = joined ? (joined[1] ?? joined[2]) : undefined;
  return rest === undefined ? label : (/^\((\d+)\)$/.exec(rest)?.[1] ?? rest);
}

/** A value with its unit, taking "per mm³" from a measure that carries it in its name: "112 per mm³". */
export function valueWithUnit(v: number | null, metric: Pick<MetricSpec, "format" | "unit" | "label">): string {
  const per = /\b(per \S+)$/.exec(metric.label)?.[1];
  return per && !metric.unit && metric.format === "number" && isFiniteNumber(v) ? `${valueText(v, metric)} ${per}` : valueText(v, metric);
}

/** One sample's value: a whole number as one ("72 pieces", never "72.0", r9 C6), a measure the dictionary gives its
    decimals at them (a fit's R² "0.31", "0.00", never "−0.0000000536" beside "0.307": r15 ood L7), any other in
    `valueWithUnit`'s style. */
export function sampleValue(v: number, metric: Pick<MetricSpec, "format" | "unit" | "label" | "digits">): string {
  if (metric.format === "number" && metric.digits !== undefined) return withUnitText(fmtValue(v, metric.digits).replace(/^-(?=[0.]+$)/, "").replace(/^-/, "−"), metric);
  const text = valueWithUnit(v, metric);
  return metric.format === "number" && !metric.unit && Number.isInteger(v) ? text.replace(/^(−?[\d,]+)\.0+(?=\D|$)/, "$1") : text;
}

/** A censoring bound as said: "475", or "139–475" when the censored samples' stacks reach different depths (never only the shallowest). */
export function boundSpan(lo: number, hi: number | null | undefined, text: (v: number) => string): string {
  return hi === null || hi === undefined || text(hi) === text(lo) ? text(lo) : `${text(lo).replace(/\s*\D+$/, "")}–${text(hi)}`;
}

/**
 * The censored conditions as said: a condition with every sample beyond the depths sampled by its name, one with only
 * some by their count ("2 of 3 Cond 5"), never a whole condition for a part of it (r10 correctness L1).
 */
export const censoredWho = (groups: readonly StripGroup[], noun = ""): string[] =>
  groups
    .filter((g) => (g.censoredAbove ?? 0) > 0)
    .map((g) => ((g.censoredAbove ?? 0) >= g.nPrimary ? said(g.name) : `${g.censoredAbove} of ${g.nPrimary} ${said(g.name)}${noun ? ` ${noun}` : ""}`));

/** What a measure no sample has a value for says, once, wherever its chart would be. */
export const NO_SAMPLE_VALUE = "No sample has a value for this measure.";

/** A p or q value (lib/format `fmtStat`, the one rule app-wide): "0.0012", "0.5", "2.0×10⁻⁵". */
export const statText = (v: number | null): string => fmtStat(v);

/**
 * An upper bound on a p or q, as `statText` writes it but rounded up, never down: "≤ 0.013" for a largest q of 0.0123,
 * so the bound stays true of every value under it.
 */
export function statCeil(v: number | null): string {
  if (!isFiniteNumber(v) || v <= 0) return statText(v);
  const step = 10 ** (Math.floor(Math.log10(v)) - 1);
  // a tiny margin keeps a value already on two figures (0.012) where it is
  const up = (s: number) => Math.ceil(v / s - 1e-9) * s;
  // a bound rounded up to the clear level or past it while every value is below it takes one more digit
  // ("q ≤ 0.0492", never "q ≤ 0.05" for values that are all clear)
  if (belowAlpha(v) && up(step) >= ALPHA) return String(sig3(up(step / 10)));
  // a rounded bound drops a trailing zero as the fixed form does: "≤ 1×10⁻⁵", never "≤ 1.0×10⁻⁵" (r13 aes X10)
  return up(step) < P_SCI_BELOW ? sciText(up(step), 1, true) : statText(up(step));
}

/** A q as a chart's label and a panel's line write it: "q 0.0012", "q < 10⁻¹⁵", never "q" at a line's end (aes N10, r13 aes X7). */
export const qLabel = (q: number | null) => `q\u00a0${statText(q)}`;

/** "q = 0.094", "q = 7.6×10⁻¹¹" or "q < 10⁻¹⁵". */
export const qText = (q: number | null, name = "q") => {
  const t = statText(q);
  return t.startsWith("<") ? `${name} ${t}` : `${name} = ${t}`;
};

/** A name and its statistics in one parenthesis: "NN distance (q = 0.01)", and "spacing pattern (Clark–Evans R; q = 0.029)"
    for a name that ends in its own, never two side by side (r15 quant walk S9). */
export const withFacts = (name: string, facts: string) => (name.endsWith(")") ? `${name.slice(0, -1)}; ${facts})` : `${name} (${facts})`);

/** Cliff's δ signed to two decimals: "+1.00", "−0.33". */
export function deltaText(d: number | null): string {
  if (!isFiniteNumber(d)) return MISSING;
  const t = Math.abs(d).toFixed(2);
  return d > 0 ? `+${t}` : d < 0 ? `${MINUS}${t}` : t;
}

/** Spearman's ρ in the one style for a signed statistic, as Cliff's δ: two decimals, signed ("+0.91", "−0.70"); every ρ on screen (hc M3). */
export const rhoText = deltaText;

/** The one level below which a q (or p) is a clear result, everywhere a result is called clear. */
export const SIGNIFICANT = ALPHA;

/** Whether `q` is a clear result: q < 0.05 and nothing else (a q of exactly 0.05, however stored, is not). */
export const isClear = (q: number | null): boolean => isFiniteNumber(q) && belowAlpha(q, SIGNIFICANT);

/** A condition's samples that count (extra fields left out). */
export const primaryValues = (g: StripGroup): number[] => g.points.filter((p) => !p.aux).map((p) => p.value);

/** Whether every counted sample of `hi` lies above every counted sample of `lo`. */
export function above(hi: StripGroup, lo: StripGroup): boolean {
  const a = primaryValues(hi);
  const b = primaryValues(lo);
  return a.length > 0 && b.length > 0 && Math.min(...a) > Math.max(...b);
}

/** The tests of one measure (a per-window column matches its metric and window). */
export const testsOf = (tests: readonly Contrast[], column: string): Contrast[] =>
  tests.filter((t) => t.metric === column || (t.window !== "" && `${t.metric}_${t.window}` === column));

/**
 * The test between `a` and `b` as the run wrote it: δ always reads the same way round (its
 * first condition against its second, as in the tables and the δ chart), whichever way the
 * pair is chosen, so that one pair never shows δ with two signs.
 */
export const runTest = (tests: readonly Contrast[], a: string, b: string): Contrast | null => tests.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a)) ?? null;

/** The condition a test's δ says tends higher ("" for none). */
export const higherOf = (t: Pick<Contrast, "a" | "b" | "delta">): string => (t.delta === null || t.delta === 0 ? "" : t.delta > 0 ? t.a : t.b);

/** "Cliff's δ of A against B": the one way every view names a test's δ. */
export const deltaOf = (t: Pick<Contrast, "a" | "b">): string => `Cliff's δ of ${t.a} against ${t.b}`;

/** A measure's correction family: how many tests its q values were corrected across, and whether that is every test of the run. */
export interface TestFamily {
  n: number;
  ofRun: boolean;
  /** The one measure every test of the family is of (its windows), in prose: "normalised AUC"; absent for a mixed family. */
  measure?: string;
  /** The family is a side run's (a test chosen after the run, on its table). */
  side?: boolean;
}

/**
 * The family a measure's tests were corrected in. The run names each family in its test and
 * correction columns (a depth run corrects its AUC windows apart from λ), so the family is
 * the tests with a p value that share both; none when the measure has no test.
 */
export function familyOf(tests: readonly Contrast[], column: string): TestFamily {
  const first = testsOf(tests, column)[0];
  const ran = tests.filter((t) => t.p !== null);
  const members = first ? ran.filter((t) => t.test === first.test && t.correction === first.correction && (t.family ?? "") === (first.family ?? "")) : [];
  const n = members.length;
  const metrics = new Set(members.map((t) => t.metric));
  const measure = metrics.size === 1 && members.some((t) => t.window) ? inProse(metricInfo(first!.metric).label) : undefined;
  return { n, ofRun: n > 0 && n === ran.length, ...(measure && { measure }), ...(members.some((t) => t.afterRun) && { side: true }) };
}

/** A family's correction in words: Benjamini–Hochberg across its tests, or none for a single test. */
/** The tests a correction ran over, named for what they are: "this run's 18 tests", "the 3 tests of the side run that tested it". */
export const familyText = (f: TestFamily): string =>
  f.side ? `the ${f.n} tests of the run that tested it` : f.ofRun ? `this run's ${f.n} tests` : f.measure ? `this run's ${f.n} ${f.measure} tests` : `${f.n} of this run's tests`;

export const correctionPhrase = (f: TestFamily): string => (f.n > 1 ? `Benjamini–Hochberg FDR across ${f.n} tests` : SINGLE_TEST);

/** The family name the run gives a measure switched on for it and tested apart from its main measures (A1: main-family q unchanged). */
export { SECONDARY };

/** Whether a test is in the run's secondary family: tested apart, with its own correction. */
export const isSecondary = (t: Pick<Contrast, "family">) => t.family === SECONDARY;

/** The tests that ran, strongest first: smallest q, then largest |δ|. */
export function strongestFirst(tests: readonly Contrast[]): Contrast[] {
  const ran = tests.filter((t) => t.q !== null);
  return [...ran].sort((x, y) => x.q! - y.q! || Math.abs(y.delta ?? 0) - Math.abs(x.delta ?? 0));
}

/** "2 samples", "1 sample". */
export const samplesText = (n: number) => `${n} sample${n === 1 ? "" : "s"}`;
