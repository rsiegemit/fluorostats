// The one dictionary of output columns in a biologist's words: label, unit,
// format and help for every per-stack column the interface shows, keyed by the
// batch drivers' own column names. The live preview, the run summary, the
// contrasts and the Methods prose all read their wording here. The entries
// themselves live in measures.json, which the command line's figures read too
// (fluorostats.measures), so a figure names a measure as the board does.

import type { AnalysisId, Scalar } from "@/api/types";
import { asFinite, fmtFold, fmtPercent, fmtValue, upperFirst } from "./format";
import { windowTitle } from "./windows";
import { fromVocabulary } from "./vocabulary";

// The package's measures.json as served (`vocabulary.ts`): every known column ("<analysis>:<column>" only where an
// analysis writes a column under a name another analysis uses for something else: domains' volume_fraction), the units
// a column name ends a word with, and the words a column name abbreviates or should not lower-case.
const table = fromVocabulary(({ measures }) => {
  const metrics = measures.measures as unknown as Record<string, MetricInfo>;
  return {
    metrics,
    units: measures.units as Record<string, string>,
    words: measures.words as Record<string, string>,
    // a label that is not a noun (a place: "In the largest piece") by the noun phrase prose names it with (r14 hc R9)
    prose: new Map(Object.values(metrics).flatMap((m) => (m.prose ? [[m.label, m.prose] as const] : []))),
    labels: new Set(Object.values(metrics).map((m) => m.label)),
  };
});

export type ValueFormat = "number" | "percent" | "fold";

export interface MetricInfo {
  label: string;
  /** The measure as a noun mid-sentence, where its label is not one ("In the largest piece": "share of signal in the largest piece"). */
  prose?: string;
  unit?: string;
  format: ValueFormat;
  /** Decimals to show (fewest that make sense when absent). */
  digits?: number;
  /** What the metric means, in a sentence a biologist would use. */
  help: string;
  /** One column per AUC window (`<column>_<window label>`), or per depth (`retention_240um`). */
  perWindow?: boolean;
  /** Between the label and its window or depth in a column's name: ", " (default), or " at ". */
  windowJoin?: string;
  /** A record of the run (calibration, a yes/no flag), not a measurement: not offered as a chart. */
  bookkeeping?: boolean;
  /** A check of the image or the fit (signal-to-noise, a fit's R²), not a measure of the sample: never offered as a method to compare. */
  check?: boolean;
  /** A part of a fit or step the run may not have made (a fitted floor): offered as a measure only where a row has a value. */
  recordedOnly?: boolean;
  /** An angle that wraps round: 180 for an axis (10° and 190° are the same line), 360 for a direction. Charted round, not on a line. */
  circular?: 180 | 360;
  /** The column (of the same row) that is 1 where this value is valid, e.g. an accepted fit; elsewhere the value is missing, as the run's own summaries and tests count it. */
  validWhen?: string;
  /** Why a value is missing, in the few words under a condition ("no accepted fit"; default "no value"). */
  missingWhy?: string;
  /** The columns (of the same row) saying a missing value is right-censored, not absent: `above` reads "above" where the value lies beyond `bound` (e.g. λ longer than the stack is deep). */
  censored?: { above: string; bound: string };
}

/** The ring a share-per-ring column names (radial_fraction_shell_<k>, 1 = innermost), or null: as many rings as the run wrote. */
export function shellNumber(column: string): number | null {
  const m = /^radial_fraction_shell_(\d+)$/.exec(column);
  return m ? Number(m[1]) : null;
}

const shellInfo = (k: number): MetricInfo => ({
  label: `Objects in ring ${k}`,
  format: "percent",
  help: `Share of the objects in ring ${k} round the centre; the rings are of equal width, from the centre (ring 1) out to the farthest object.`,
});

/**
 * Readouts that compare a stack's 3D segmentation with its 2D shortcuts (a projection, the middle or brightest
 * slice): on single planes they only repeat the 2D readouts, so they are not shown. The engine's preview leaves out
 * the same ones (`gui/preview.py` VIABILITY_3D).
 */
export const DEPTH_ONLY: ReadonlySet<string> = new Set([
  "live_frac_mip",
  "live_frac_3d",
  "overestimate_mip",
  "live_frac_midplane",
  "live_frac_brightest",
  "viability_3d",
  "viability_mip",
  "viability_midplane",
  "viability_brightest",
  "viability_mean_slices",
]);

/**
 * The words of a column the dictionary does not know: "mean_cluster_area_px" → "Mean cluster
 * area (px)", "nucleus_vol_um3_median" → "Nucleus volume median (µm³)", "nn_dist" → "NN
 * distance", "density_per_mm3" → "Density per mm³" (a unit after "per" stays in place).
 */
export function humanise(key: string): string {
  const parts = key.split("_").filter(Boolean);
  const at = parts.findIndex((w, i) => table().units[w.toLowerCase()] !== undefined && parts[i - 1]?.toLowerCase() !== "per");
  const unit = at < 0 ? undefined : table().units[parts[at]!.toLowerCase()];
  const words = parts
    .filter((_, i) => i !== at)
    .map((w) => table().words[w.toLowerCase()] ?? table().units[w.toLowerCase()] ?? w)
    .join(" ");
  const text = upperFirst(words);
  return unit ? (text ? `${text} (${unit})` : unit) : text;
}

/** The per-window metric a column such as "auc_absolute_0_100um" belongs to, if any. */
const windowBase = (column: string) => Object.keys(table().metrics).find((k) => table().metrics[k]!.perWindow && column.startsWith(`${k}_`));

/** A per-window or per-depth measure's label with its window: "Normalised AUC, 0–100 µm", "Signal left at 240 µm". */
export const windowedLabel = (info: Pick<MetricInfo, "label" | "windowJoin">, window: string): string => shownUnits(`${info.label}${info.windowJoin ?? ", "}${windowTitle(window)}`);

/** A column in words: the analysis's own meaning first, then the shared one, then a per-window metric with its window ("Normalised AUC, full depth"), else humanised. */
export function metricInfo(column: string, analysis?: AnalysisId | null): MetricInfo {
  return inPixels || inSlices ? pixelUnits(metricInfoAsMeasured(column, analysis)) : metricInfoAsMeasured(column, analysis);
}

function metricInfoAsMeasured(column: string, analysis?: AnalysisId | null): MetricInfo {
  const known = (analysis && table().metrics[`${analysis}:${column}`]) || table().metrics[column];
  if (known) return known;
  const base = windowBase(column);
  if (base) return { ...table().metrics[base]!, label: windowedLabel(table().metrics[base]!, column.slice(base.length + 1)) };
  const shell = shellNumber(column);
  return shell !== null ? shellInfo(shell) : { label: humanise(column), format: "number", help: "" };
}

/** How the units show: `true` in pixels (the files record no pixel size: 1 µm per pixel assumed, so lengths, areas and
    densities are in pixels), `"slices"` for a depth analysis of files that record no z-step
    (every length along z is in slices, never "px"), `false` as measured (µm). */
export type PixelUnits = boolean | "slices";

/** The unit depth is shown in for a stack lacking a size on the axes `missing` (its `missing_axes`, or a run's
    `uncalibrated` note's `axes`): µm while its z-step is known, slices when it is not, whatever the in-plane size: depth
    runs along z, so only the z-step decides (r37 walk F-3). */
export const depthUnitsOf = (missing: ReadonlySet<string>): PixelUnits => (missing.has("z") ? "slices" : false);

/** Whether the run shown measured files that record no pixel size (1 µm per pixel assumed): its lengths, areas and
    densities are then in pixels, and every unit says so. Each view that shows units holds its own answer
    (`usePixelUnits`); the one mounted last decides, so a view leaving after the next one drew never resets it. */
let inPixels = false;
let inSlices = false;
const held = new Map<string, PixelUnits>();
const settle = () => {
  const now = [...held.values()].pop() ?? false;
  inPixels = now === true;
  inSlices = now === "slices";
};

/** A view's answer, held until it lets go (`releasePixelUnits`): the newest view's answer is every unit's. */
export function holdPixelUnits(view: string, on: PixelUnits): void {
  held.set(view, on);
  settle();
}

/** A view that no longer shows lets go of its answer; the view before it decides again (µm when none is left). */
export function releasePixelUnits(view: string): void {
  held.delete(view);
  settle();
}

/** Show every unit in pixels or as measured, whatever views held (a test's or a script's one switch). */
export function setPixelUnits(on: PixelUnits): void {
  held.clear();
  holdPixelUnits("set", on);
}

/** One of two twin columns of one measure ("mean_cluster_area_px" beside "…_um2") whose twin is shown in its place: the
    µm² one when the files are calibrated, the pixel one when not (1 µm per pixel assumed, so its µm² twin is the same
    number, never shown as px²). Each area is listed, tested and trended once (r13 ood M4, r14 walk-4 G2). */
export const twinShownInstead = (column: string, columns: readonly string[]): boolean => {
  const [unit, twin] = inPixels ? ["_um2", "_px"] : ["_px", "_um2"];
  return column.endsWith(unit) && columns.includes(`${column.slice(0, -unit.length)}${twin}`);
};

// A unit as measured, in the pixels a run of uncalibrated files measured it in (1 µm per pixel was assumed).
const PIXEL_UNITS: [RegExp, string][] = [
  [/µm³|µm\^3/g, "voxels"],
  [/µm²/g, "px²"],
  [/µm/g, "px"],
  [/mm³/g, "10⁹ voxels"],
  [/mm²/g, "10⁶ px²"],
];
export const inPixelWords = (text: string) => PIXEL_UNITS.reduce((t, [unit, px]) => t.replace(unit, px), text);

/** A length as measured along z in slices (1 µm per slice was assumed): "0–200 µm" → "0–200 slices", "1 µm" → "1 slice".
    The in-plane units (µm², µm³) are untouched: their size was read. */
export const inSliceWords = (text: string) => text.replace(/(?<![\d.–-])1 µm(?![²³^])/g, "1 slice").replace(/µm(?![²³^])/g, "slices");

/** Words that name a unit ("Depth (µm)"), in pixels while a run of uncalibrated files shows (`setPixelUnits`), in slices while a depth analysis of files with no z-step does. */
export const shownUnits = (text: string) => (inPixels ? inPixelWords(text) : inSlices ? inSliceWords(text) : text);

/** A measure's words with its units as shown (pixels or slices). */
function pixelUnits(info: MetricInfo): MetricInfo {
  return { ...info, label: shownUnits(info.label), ...(info.unit ? { unit: shownUnits(info.unit) } : {}) };
}

/** Whether the dictionary names `column` a measure under any analysis ("domains:density_per_mm3" too): a table
    read without its run still never offers it as a grouping. */
export const isMeasureAnywhere = (column: string): boolean =>
  isKnownMeasure(column) || Object.entries(table().metrics).some(([key, info]) => key.endsWith(`:${column}`) && !info.bookkeeping && !info.recordedOnly);

/** Whether the dictionary names `column` as a measure (or a measure's window) a run always records, not a record of how it was made nor a part of a fit it may not have made (`recordedOnly`). */
export const isKnownMeasure = (column: string): boolean => {
  const info = table().metrics[column] ?? (windowBase(column) ? table().metrics[windowBase(column)!] : undefined);
  return !!info && !info.bookkeeping && !info.recordedOnly;
};

/** A per-sample column's metric; a per-window column ("auc_absolute_0_100um") is read as its metric and window label. */
export function columnMetric(column: string, analysis?: AnalysisId | null): { info: MetricInfo; window: string | null } {
  if ((analysis && table().metrics[`${analysis}:${column}`]) || table().metrics[column]) return { info: metricInfo(column, analysis), window: null };
  const base = windowBase(column);
  // in pixels as `metricInfo` reads a column (r15 desktop M1)
  return base ? { info: inPixels || inSlices ? pixelUnits(table().metrics[base]!) : table().metrics[base]!, window: column.slice(base.length + 1) } : { info: metricInfo(column, analysis), window: null };
}

/**
 * The row filters that keep only the valid values of `metrics` (each one's `validWhen` column
 * is 1, e.g. lambda_fit_ok=1), for the columns `columns` has: the exclusions the run's own
 * summaries, tests and board apply, which every side run that sends rows applies too.
 */
export const validityFilters = (metrics: readonly string[], columns: readonly string[]): string[] =>
  [...new Set(metrics.flatMap((m) => columnMetric(m).info.validWhen ?? []))].filter((c) => columns.includes(c)).map((c) => `${c}=1`);

/** `validityFilters` for each measure alone ("lambda_um:lambda_fit_ok=1"): the other measures keep every row. */
export const measureValidityFilters = (metrics: readonly string[], columns: readonly string[]): string[] =>
  [...new Set(metrics)].flatMap((m) => {
    const valid = columnMetric(m).info.validWhen;
    return valid && columns.includes(valid) ? [`${m}:${valid}=1`] : [];
  });

/** A depth window's label: the measure, then the window ("Normalised AUC, 0–200 µm", "…, full depth", "Signal left at 240 µm"). */
const WINDOWED = /^(.+?)(, | at )(\d[\d.]*–\d[\d.]* (?:µm|px|slices)|\d[\d.]* (?:µm|px|slices?)|full depth)$/;

/** A depth window's label split into its measure and the window with its joint; null for any other label. */
const windowedParts = (label: string): { head: string; tail: string } | null => {
  const m = WINDOWED.exec(label);
  return m ? { head: m[1]!, tail: `${m[2]}${m[3]}` } : null;
};

/** A label and its unit in brackets, "Network length (µm)"; a label that already ends in brackets takes the unit
    inside them, "Viability (by area, %)", never a second pair ("Viability (by area) (%)"). A depth window's
    label takes the unit after its measure, so every window reads alike and a window's own µm is never
    followed by "(µm)" again: "Normalised AUC (µm), 0–200 µm", "Normalised AUC (µm), full depth". */
export function labelWithUnit(label: string, unit: string | null | undefined): string {
  if (!unit) return label;
  const windowed = windowedParts(label);
  if (windowed) return `${labelWithUnit(windowed.head, unit)}${windowed.tail}`;
  if (label.includes(unit)) return label;
  return label.endsWith(")") ? `${label.slice(0, -1)}, ${unit})` : `${label} (${unit})`;
}

/** A value axis's title: the measure and its unit, "Volume fraction (%)", "Network length (µm)"; never the unit twice ("Normalised AUC, 0–200 µm"). */
export function axisTitle(info: Pick<MetricInfo, "label" | "format" | "unit">): string {
  return labelWithUnit(info.label, info.format === "percent" ? "%" : info.format === "fold" ? "×" : info.unit);
}

/** A value in its metric's format: the number, and the unit to show beside it ("%" for a share). */
export function metricValue(info: MetricInfo, v: Scalar | undefined): { value: string; unit?: string } {
  const x = asFinite(v);
  if (info.format === "percent") return { value: fmtPercent(x, info.digits, true).replace(" %", ""), unit: "%" };
  if (info.format === "fold") return { value: fmtFold(x, info.digits, true), unit: info.unit };
  return { value: fmtValue(x, info.digits), unit: info.unit };
}

/**
 * What a panel says of an angle (`circular`) in place of a ranking or a test: never ranked, compared or tested for a
 * trend, as the run leaves it untested (`report._NOT_RANKED`: 179° and 1° lie close, ranked far apart) (r13 corr M-new1).
 */
export const ANGLE_NOT_RANKED = "An angle: not ranked or tested (179° and 1° lie close)";

/** A label inside a sentence: "Penetration constant λ" → "penetration constant λ"; acronyms stay ("AUC"). */
export function inProse(label: string): string {
  const prose = table().prose.get(label);
  if (prose) return prose;
  const second = label.charAt(1);
  // a measure named after a person keeps the name's capital mid-sentence ("Euler number", "Clark–Evans R")
  if (EPONYM.test(label)) return label;
  return second && second === second.toUpperCase() && second !== second.toLowerCase() ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

/** A measure named mid-sentence by its column: a label of the catalogue in prose ("penetration constant λ"); a column the
    catalogue does not know (a user's own) as it is shown, its case never changed ("Fluorostats") (r15 paper RG2). */
export function columnInProse(column: string, label: string): string {
  return isCatalogued(column, label) ? inProse(label) : label;
}

/** Whether a measure is the catalogue's: its column (a window or shell of one too) or its label is one it knows; a user's own is neither. */
const isCatalogued = (column: string, label: string): boolean =>
  !!table().metrics[column] || table().labels.has(label) || Object.keys(table().metrics).some((k) => k.endsWith(`:${column}`)) || !!windowBase(column) || shellNumber(column) !== null;


const EPONYM = /^(Euler|Clark|Gini|Ripley|Morisita|Pearson|Spearman|Cliff|Mann|Feret|Shannon|Jonckheere|Welch|Hill|Otsu|Li|Gaussian|Fiji|Moran|Hessian|Sholl)\b/;

/** A condition's name in prose: a name of numbers alone ("4", "12", "0.5") quoted so that it reads as a name, never a count; any other as written. */
export const conditionName = (name: string) => (/^[\s\p{Nd}.,%+−-]+$/u.test(name) && /\p{Nd}/u.test(name) ? `“${name.trim()}”` : name);

/** A condition's name in a sentence: one holding brackets or list punctuation ("Contrôle (n=3)") is quoted, so its count is
    never read as part of it (r14 ood L14). */
export const namedCondition = (name: string) => (/[(),;]/.test(name) ? `“${name.trim()}”` : conditionName(name));
