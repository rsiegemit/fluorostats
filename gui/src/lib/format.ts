// Number formatting shared by every view: one style for µm, %, fold-changes.

import { ALPHA, ALPHA_REL_TOL } from "./copy";

/** Whether `v` is a number other than NaN or ±Infinity. */
export const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** `v` when it is a finite number, else null. */
export const asFinite = (v: unknown): number | null => (isFiniteNumber(v) ? v : null);

const SUPERSCRIPT: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };

/** The one scientific style for a tiny or huge number, app-wide: "7.6×10⁻¹¹" (`digits` after the point, or
    `trim` to drop trailing zeros), the real minus. */
export function sciText(v: number, digits: number, trim = false): string {
  const [m, e] = v.toExponential(digits).split("e") as [string, string];
  const mantissa = trim ? String(Number(m)) : m;
  return `${mantissa.replace("-", "−")}×10${[...e.replace("+", "")].map((c) => SUPERSCRIPT[c]).join("")}`;
}

/** Below this a p or q is written in scientific notation, everywhere one is shown. */
export const P_SCI_BELOW = 1e-4;
/** A p of 0 is below what the test's arithmetic can tell from 0. */
const ZERO_P = "< 10⁻¹⁵";

/** The most significant figures a p or q takes to stay on its own side of the clear level. */
const MAX_P_FIGURES = 6;

/** Whether a p or q is `level` itself, up to floating point: an exact 0.05 from Benjamini–Hochberg is stored as 0.049999999999999996 (r14 corr H-A). */
export const atAlpha = (v: number, level = ALPHA): boolean => Math.abs(v - level) <= ALPHA_REL_TOL * level;

/** Whether a p or q is below `level` and not `level` itself: the one rule wherever a result is called clear (a q of exactly 0.05 is not). */
export const belowAlpha = (v: number, level = ALPHA): boolean => v < level && !atAlpha(v, level);

/** Whether `q` is a clear result: a number below the significance level (`belowAlpha`; a q of exactly 0.05, however stored, is not). */
export const isClear = (q: number | null): boolean => isFiniteNumber(q) && belowAlpha(q);

/** Whether `shown` (a p or q as written) reads on the other side of the clear level from `v`, or as the level itself when `v` is not. */
const crossesAlpha = (shown: number, v: number) => (shown === ALPHA ? !atAlpha(v) : belowAlpha(shown) !== belowAlpha(v));

/**
 * A p or q value, the one rule app-wide (board, tables, sweeps, Methods): two significant figures in fixed
 * decimals ("0.0012", "0.5"), scientific only below 1×10⁻⁴, its mantissa's second figure kept ("2.0×10⁻⁵"); "—" when none.
 * Never rounded onto or across the clear level: as many more figures as that takes ("0.0499", "0.0501", never "0.05"
 * for a value that is not 0.05) (r13 corr R1).
 */
export function fmtStat(v: number | null | undefined): string {
  if (!isFiniteNumber(v)) return MISSING;
  if (v === 0) return ZERO_P;
  if (Math.abs(v) < P_SCI_BELOW) return sciText(v, 1);
  let figures = 2;
  while (figures < MAX_P_FIGURES && crossesAlpha(Number(v.toPrecision(figures)), v)) figures += 1;
  return String(Number(v.toPrecision(figures)));
}

/** A formatter to `digits` decimals; `pad` keeps trailing zeros ("51.0"), else they are dropped ("51").
    A negative value that rounds to zero reads as zero, never "-0.000". */
const nf = (digits: number, pad = false) => {
  const f = new Intl.NumberFormat("en-US", { maximumFractionDigits: digits, minimumFractionDigits: pad ? digits : 0 });
  return { format: (v: number) => f.format(v).replace(/^-(0(\.0+)?)$/, "$1") };
};

/** The one mark a missing value is shown as: tables, stat lists, charts and sentences test for it by this name. */
export const MISSING = "—";

/** A label without the explanation in its closing parenthesis: "Otsu (most images)" → "Otsu", one rule for every choice
    and family name said in a sentence or a cell. */
export const withoutAside = (label: string) => label.replace(/\s*\(.*\)$/, "");

/** A shown value with its unit after a no-break space ("12.3 µm"); a missing value takes no unit. */
export const unitAfter = (text: string, unit: string | null | undefined) => (unit && text !== MISSING ? `${text}\u00a0${unit}` : text);

/** A number with sensible precision for its size; em dash for missing values. */
export function fmtNumber(v: number | null | undefined, digits?: number): string {
  if (!isFiniteNumber(v)) return MISSING;
  const a = Math.abs(v);
  const d = digits ?? (a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 1 : a >= 1 ? 2 : 3);
  return nf(d).format(v);
}

/**
 * A measured value or statistic, as tables and sentences show it beside others: three significant
 * figures from 0.1 to 999 (a whole number above, three decimals below), trailing zeros kept, so
 * "39.0" sits beside "48.1" and "−0.540" beside "0.383". A whole number (a count, a rank statistic)
 * stays whole; `digits` fixes the decimals instead.
 */
export function fmtValue(v: number | null | undefined, digits?: number): string {
  if (!isFiniteNumber(v)) return MISSING;
  const d = digits ?? (Number.isInteger(v) ? 0 : sigDecimals(v));
  return nf(d, true).format(v);
}

/** The decimals that give `v` three significant figures from 0.1 to 999. */
const sigDecimals = (v: number) => {
  const a = Math.abs(v);
  return a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
};

/** The real minus sign, for a value's text. */
/** A number's text with the real minus sign ("−0.079"); a value that rounds to zero has no sign ("-0.00" → "0.00"). */
export const realMinus = (text: string) => (/^-0(\.0+)?$/.test(text) ? text.slice(1) : text.replace(/^-/, "−"));

/** A fit's R² as every view prints it: two decimals, a fit of no use "0.00", never "-0.00" or "0" (`depth_fit.r2_text`). */
export const r2Text = (v: number | null | undefined) => realMinus(fmtValue(v, 2));

/** From here a value is written in scientific notation ("1.15×10⁹"): a whole number of ten digits or more reads as none. */
const SIG_SCI = 1e9;

/** The significant figures a value is rounded to wherever it is shown in words or on a chart (r14 hc R7). */
export const SIG_FIGS = 3;

/** `v` to `SIG_FIGS` significant figures, as a number, so its trailing zeros go (1.20 → 1.2). */
export const sig3 = (v: number): number => Number(v.toPrecision(SIG_FIGS));

/** The decimals three significant figures of `v` take: none from 100, more below 1 (0.0123 → 4). */
export const sigFigureDecimals = (v: number): number => {
  const a = Math.abs(v);
  return a >= 10 ** (SIG_FIGS - 1) || a === 0 ? 0 : Math.max(0, SIG_FIGS - 1 - Math.floor(Math.log10(a)));
};

/**
 * The one style for a measured value everywhere a result is said or drawn: three significant figures ("0.0123", "4.56",
 * "45.6"), from 100 a whole number rounded to three figures and grouped ("368", "51,200", "368,000", "1,150,000"), never
 * "1.15 M" beside full numbers; a whole number (a count) exact ("3,581"); from a billion "1.15×10⁹"; the real minus. `decimals` fixes the decimals instead (one
 * precision for every value of a chart: `chartDecimals`). `count` false: the value is never a count (a mean), so a whole
 * one is rounded as any other ("216,000" beside "210,000", never "216,005": r13 corr L6), as is a measure with a unit
 * ("60,100" beside "42,400", never "60,087": r13 walk-6 M6).
 */
export function fmtSig(v: number, decimals?: number, count = true): string {
  const a = Math.abs(v);
  if (a >= SIG_SCI) return sciText(v, 2);
  const d = decimals ?? sigFigureDecimals(v);
  // a whole number (a count) stays exact; any other is rounded to its three figures
  const shown = decimals === undefined && a >= 100 && !(count && Number.isInteger(v)) ? sig3(v) : v;
  return realMinus(new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: a >= 1000 }).format(shown));
}

/** One precision for every value of a chart or column (`fmtSig`'s decimals): the three significant figures of the largest. */
export function chartDecimals(values: readonly number[]): number {
  const finite = values.filter(isFiniteNumber);
  return finite.length ? sigFigureDecimals(Math.max(...finite.map(Math.abs))) : 0;
}

/** A measurement (never a count), to three significant figures even when it lands on a whole number: 39 → "39.0". */
export const fmtMeasure = (v: number | null | undefined): string => fmtValue(v, isFiniteNumber(v) ? sigDecimals(v) : undefined);

/** A fraction in [0, 1] as a percentage ("13.5 %"); `pad` keeps trailing zeros ("13.0 %"). */
export function fmtPercent(fraction: number | null | undefined, digits = 1, pad = false): string {
  if (!isFiniteNumber(fraction)) return MISSING;
  return `${nf(digits, pad).format(fraction * 100)} %`;
}

/** A ratio as a fold-change ("1.86×"); `pad` keeps trailing zeros ("1.80×"). */
export function fmtFold(v: number | null | undefined, digits = 2, pad = false): string {
  if (!isFiniteNumber(v)) return MISSING;
  return `${nf(digits, pad).format(v)}×`;
}

/** Bytes as a file size ("1.2 GB"). */
export function fmtBytes(bytes: number | null | undefined): string {
  if (!isFiniteNumber(bytes)) return MISSING;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${nf(i === 0 ? 0 : 1).format(v)} ${units[i]}`;
}

/** A duration in seconds ("8.2 s", "3 min 05 s"). */
export function fmtDuration(seconds: number | null | undefined): string {
  if (!isFiniteNumber(seconds)) return MISSING;
  // Round once, up front, so 119.6 s reads "2 min 00 s", never "1 min 60 s".
  if (Math.round(seconds * 10) / 10 < 60) return `${nf(1).format(seconds)} s`;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m} min ${String(s).padStart(2, "0")} s`;
}

/** The deepest folder holding every path (``null`` for none or no shared folder). */
export function commonFolder(paths: string[]): string | null {
  if (!paths.length) return null;
  const split = paths.map((p) => dirname(p).split(/[\\/]/));
  const first = split[0]!;
  let n = first.length;
  for (const parts of split.slice(1)) {
    let i = 0;
    while (i < n && i < parts.length && parts[i] === first[i]) i += 1;
    n = i;
  }
  const shared = first.slice(0, n).join("/");
  return n > 1 && shared ? shared : null;
}

/** The last path component. */
/** The most characters a path shows whole, before its middle gives way to "…": one limit for every path (hc L5). */
export const PATH_CHARS = 44;

/** A long path cut in its middle, never inside its last folder's name: "/Users/me/…/fluorostats/gui". */
export function middlePath(path: string, max = PATH_CHARS): string {
  if (path.length <= max) return path;
  const parts = path.split(/(?<=[\\/])/);
  const last = parts.pop() ?? path;
  let head = "";
  for (const part of parts) {
    if (head.length + part.length + last.length + 1 > max) break;
    head += part;
  }
  const sep = path.includes("/") ? "/" : "\\";
  return `${head}…${sep}${last}`;
}

/** `text` as the end of a sentence: one stop after it, never two (a server's message may end with its own). */
export const stopped = (text: string) => (/[.!?…]$/.test(text.trimEnd()) ? text.trimEnd() : `${text.trimEnd()}.`);

export const basename = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? path;

/** Files by name, a name another of them shares with its folder ("A/z.tif", "B/z.tif"), as the run's labels tell them apart;
    a name one of `among` (other files, not listed: the stacks kept in the run) has counts as shared too. */
export const namesApart = (paths: readonly string[], among: readonly string[] = []): string[] => {
  const all = [...paths, ...among.filter((q) => !paths.includes(q))];
  return paths.map((p) => (all.filter((q) => basename(q) === basename(p)).length > 1 ? p.split(/[\\/]/).slice(-2).join("/") : basename(p)));
};

/** A file name without its extension (".ome.tif" counts as one): "dextran 1.oib" → "dextran 1".
    Any folder part is kept: "figures/a.png" → "figures/a". */
export const fileStem = (name: string) => name.replace(/(\.ome)?\.[A-Za-z0-9]+$/, "");

/** Words at the start of a sentence: a Latin lowercase first letter made capital ("area" → "Area"); a Greek letter,
    symbol or digit kept as written, since capitals change what it names ("β-method", "µm", "ß") (r14 paper G2). */
export const upperFirst = (text: string) => (/^[a-zà-öø-þ]/.test(text) ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text);

/**
 * Words in a list: "a", "a and b", "a, b and c"; with `word` "or", "a, b or c". The one English list join every view uses.
 * Items that hold the joining word themselves take a serial comma ("x, y and z, and w"); items that also hold commas
 * (outside a parenthesis) are kept apart by semicolons ("x, y; and z"), so no item reads as part of the next.
 */
export function listed(xs: readonly string[], word = "and"): string {
  if (xs.length < 2) return xs[0] ?? "";
  const head = xs.slice(0, -1);
  const bare = (x: string) => x.replace(/\([^()]*\)/g, "");
  const joins = (x: string) => bare(x).includes(` ${word} `) || bare(x).includes(" and ");
  const commas = xs.some((x) => bare(x).includes(", ")) && (xs.length > 2 || head.some(joins));
  const sep = commas ? "; " : ", ";
  return `${head.join(sep)}${commas || head.some(joins) ? sep.trimEnd() : ""} ${word} ${xs[xs.length - 1]}`;
}

/** The folder holding a path. */
export const dirname = (path: string) => path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "") || "/";

/** A path without its trailing separators; a root ("/", "\") stays itself. */
export const trimSep = (path: string) => (path.length > 1 ? path.replace(/[\\/]+$/, "") || path.charAt(0) : path);

/** Whether `path` is `folder` or inside it, with either separator: a server on Windows writes "C:\data\A". The one rule
    every screen asks, so a stack is never inside a dataset on one screen and outside it on another. */
export function within(path: string, folder: string): boolean {
  const base = trimSep(folder);
  if (trimSep(path) === base) return true;
  return /[\\/]$/.test(base) ? path.startsWith(base) : path.startsWith(`${base}/`) || path.startsWith(`${base}\\`);
}

/** The root that holds `path` (the longest match), or null. */
export const rootOf = (path: string, roots: readonly string[]): string | null =>
  roots.filter((r) => within(path, r)).sort((a, b) => b.length - a.length)[0] ?? null;

/** A test as the commands write it, in words: the en dash between its authors' names ("Mann–Whitney U"). */
export const testText = (v: string) => v.replace(/\b(Mann|Kruskal|Scheirer|Ray|Jonckheere)-(?=[A-Z])/g, "$1–");

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** The one table of numbers in words: up to ten in words ("two", "ten"), larger in digits ("12"). */
export const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);
/** A count that starts a sentence ("Two", "12"). */
export const countWord = (n: number) => upperFirst(numberWord(n));
/** A count of a thing: "3 stacks", "1 extra field"; `words` writes it as `numberWord` does ("one extra field", "12 stacks"). */
export const count = (n: number, one: string, many = `${one}s`, words = false) => `${words ? numberWord(n) : n} ${n === 1 ? one : many}`;

/** Up to three files by name, in parentheses (" (a.tif and b.tif)"), a name two share with its folder ("A/z.tif and B/z.tif"); more are only counted. */
export const fileNames = (paths: readonly string[], among: readonly string[] = []) =>
  paths.length <= 3 ? ` (${listed(namesApart(paths, among))})` : "";
