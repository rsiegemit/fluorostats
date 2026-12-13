// The run's files and table columns in words: "Per stack" for domains_per_stack.csv,
// "Share of material volume" for volume_fraction, "Cliff's δ" for cliffs_delta. The raw names
// stay in the files and show on hover; only what the screen prints changes.

import { type Analysis, type AnalysisId, type CommandOutput, ROLE, type Scalar } from "@/api/types";
import { RUN_RECORD } from "@/lib/analyses";
import { metricInfo, metricValue, labelWithUnit, shownUnits } from "@/lib/metrics";
import { channelUsed } from "@/lib/channelName";
import { sciText } from "@/lib/format";
import { deltaText, statText, uText } from "./board/words";
import { formatCell, formatNumber, type Column } from "./tableModel";
import { CI_WORDS, PROFILE_AXES, SEPARATELY, SWITCHED_ON } from "@/lib/copy";
import { windowTitle } from "@/lib/windows";
import { testText } from "@/lib/methods";
import { SECONDARY } from "@/lib/families";

/** Power's pilot samples, each group's (n_pilot_a, n_pilot_b), and as one heading over both. */
export const PILOT_SAMPLES = "Pilot samples";

/** Columns of the run's tables that are not measures. */
const COLUMN_WORDS: Record<string, string> = {
  group: "Condition",
  stack: "Stack",
  file: "File",
  role: "Sample or extra field",
  label: "Label",
  metric: "Measure",
  window: "Window",
  group_a: "First condition",
  group_b: "Second condition",
  // the quant commands' plots/pvalues.csv names the same facts so: one naming for every comparisons table (r14 walk-2 L-g)
  condition_a: "First condition",
  condition_b: "Second condition",
  n_a: "n (first)",
  n_b: "n (second)",
  U: "Mann–Whitney U",
  p: "p",
  q: "q",
  p_value: "p",
  q_value: "q",
  cliffs_delta: "Cliff's δ",
  test: "Test",
  correction: "Correction",
  reason: "Why not tested",
  not_measured_why: "Why not measured",
  // samples whose stack ends inside the window: their area covers only part of it (r13 paper N18)
  n_partial: "Samples short of the window",
  same_as: "Same values as",
  n: "n",
  mean: "Mean",
  sem: "SEM",
  sd: "SD",
  depth_um: "Depth (µm)",
  // a depth run's profile tables (depth_tables): in the board's words, never "Bg subtracted", "Normalized", "Lambda" (r13 walk-6 M5)
  raw_mean: "Raw mean intensity",
  bg_subtracted: PROFILE_AXES.bg_subtracted,
  normalized: PROFILE_AXES.normalized,
  n_primary_stacks: "Stacks",
  bg_subtracted_mean: `${PROFILE_AXES.bg_subtracted}, mean`,
  bg_subtracted_sem: `${PROFILE_AXES.bg_subtracted}, SEM`,
  normalized_mean: `${PROFILE_AXES.normalized}, mean`,
  normalized_sem: `${PROFILE_AXES.normalized}, SEM`,
  lambda_mean_um: "λ, mean (µm)",
  lambda_sem_um: "λ, SEM (µm)",
  n_lambda_ok: "Accepted λ fits",
  r_squared_mean: "Mean R² of accepted fits",
  error: "Error",
  order: "Order",
  n_groups: "Groups",
  statistic: "Statistic",
  position: "Place in the order",
  // the samples' own columns that are not measures
  condition: "Condition",
  replicate: "Replicate",
  path: "File path",
  shape: "Image size",
  channel_used: "Channel measured",
  auto_crop_box: "Part kept after cropping",
  imaged_vol_mm3: "Imaged volume (mm³)",
  voxel_size_um: "Voxel size (µm)",
  voxel_size_source: "Where the voxel size came from",
  live_channel_name: "Live channel",
  dead_channel_name: "Dead channel",
  count_method: "Counting method",
  count_method_live: "Counting method, live",
  count_method_dead: "Counting method, dead",
  count_reason_live: "Why that counting method, live",
  count_reason_dead: "Why that counting method, dead",
  count_seg_method: "Threshold for counting",
  regime_method: "Counting suited to the images",
  regime_reason: "Why that counting suits the images",
  surface_mode: "Sample surface found by",
  // statistics (stats, power)
  strata: "Stratified by",
  n_strata: "Strata pooled",
  // the word a two-factor test (its source of variation) and a user's own column (where a sample came from) share
  source: "Source",
  // a rank test's H: Kruskal–Wallis across all conditions, or Scheirer–Ray–Hare (the test column names it)
  H: "H",
  p_is_upper_bound: "p only an upper bound",
  df: "Degrees of freedom",
  z: "z",
  median_a: "Median (first)",
  median_b: "Median (second)",
  fold_change_median: "Fold change of the medians",
  ci_low: `${CI_WORDS} CI from`,
  ci_high: `${CI_WORDS} CI to`,
  ci: "Interval",
  method: "Method",
  agg: "Summary of each group",
  n_boot: "Resamples",
  seed: "Random seed",
  power: "Power",
  alpha: "Significance level",
  target_power: "Target power",
  n_required: "Samples needed per group",
  power_at_n_required: "Power there",
  max_n: "Largest size tried",
  power_at_max_n: "Power at the largest size tried",
  n_pilot_a: `${PILOT_SAMPLES} (first)`,
  n_pilot_b: `${PILOT_SAMPLES} (second)`,
  // agreement of two methods (its method_a/method_b and a/b only in its own tables: `agreementNamed`, r14 paper G1)
  subset: "Samples",
  difference: "Difference (first − second)",
  bias: "Bias",
  bias_ci_low: `Bias, ${CI_WORDS} CI from`,
  bias_ci_high: `Bias, ${CI_WORDS} CI to`,
  sd_diff: "SD of the differences",
  loa_lower: "Lower limit of agreement",
  loa_lower_ci_low: `Lower limit, ${CI_WORDS} CI from`,
  loa_lower_ci_high: `Lower limit, ${CI_WORDS} CI to`,
  loa_upper: "Upper limit of agreement",
  loa_upper_ci_low: `Upper limit, ${CI_WORDS} CI from`,
  loa_upper_ci_high: `Upper limit, ${CI_WORDS} CI to`,
  ccc: "Lin's CCC",
  ccc_ci_low: `Lin's CCC, ${CI_WORDS} CI from`,
  ccc_ci_high: `Lin's CCC, ${CI_WORDS} CI to`,
  icc: "ICC(A,1)",
  icc_ci_low: `ICC, ${CI_WORDS} CI from`,
  icc_ci_high: `ICC, ${CI_WORDS} CI to`,
  pearson: "Pearson r",
  spearman: "Spearman ρ",
  reference: "Reference",
  mae: "Mean absolute error",
  mean_bias: "Mean bias",
  residual_sd: "SD of the errors",
  bias_p: "p of no bias (one-sample t)",
  bonferroni_alpha: "Level (Bonferroni)",
  unbiased: "Not significant after Bonferroni",
  bias_finding: "Bias",
  n_left_out: "Samples left out",
  ratio: "Ratio",
  ratio_ci_low: `Ratio, ${CI_WORDS} CI from`,
  ratio_ci_high: `Ratio, ${CI_WORDS} CI to`,
  loa_ratio_lower: "Lower limit of the ratio",
  loa_ratio_upper: "Upper limit of the ratio",
  // segmentation scores
  pred: "Segmentation",
  truth: "Ground truth",
  measure: "Score",
  iou_threshold: "Overlap needed (IoU)",
  paired_by: "Paired by",
  ci_note: "Why no interval",
  dice: "Dice (foreground overlap)",
  f1: "F1 (objects found)",
  precision: "Precision",
  recall: "Recall",
  mean_iou: "Mean overlap of matches (IoU)",
  tp: "Found",
  fp: "Extra",
  fn: "Missed",
  n_pred: "Objects found",
  n_gt: "True objects",
  mAP: "Mean average precision",
  ap: "Average precision",
  n_images: "Images",
  mean_other: "Mean, other segmentation",
  mean_difference: "Mean difference",
};

/** Whether the dictionary names a column (here, or as a measure): what every header and picker must use. */
export const knownColumn = (name: string, tool: AnalysisId | null = null) => Object.hasOwn(COLUMN_WORDS, name) || metricInfo(name, tool).help !== "";

/** A per-condition summary's statistics, as a folder run's per_condition.csv suffixes its measures ("volume_fraction_mean"). */
const SUMMARY_STATS: Record<string, string> = { count: "n", mean: "mean", std: "SD", median: "median", sem: "SEM", min: "min", max: "max" };

/** A per-condition summary column read as its measure and statistic ("total_length_um_std" → the network length's SD); null for any other column. */
export function summaryColumn(name: string, tool: AnalysisId | null): { measure: string; stat: string } | null {
  const m = /^(.+)_(count|mean|std|median|sem|min|max)$/.exec(name);
  if (!m || Object.hasOwn(COLUMN_WORDS, name) || metricInfo(name, tool).help) return null;
  return metricInfo(m[1]!, tool).help ? { measure: m[1]!, stat: m[2]! } : null;
}

/** A column's name in words, with its unit: "Typical diameter (µm)", "Condition"; a share's "(%)" only
    where its cells are shown in % (`percent`, the tables), not where a measure is chosen. A condition
    summary's column says its measure and statistic: "Network length, SD (µm)", "Volume fraction, n". */
export function columnLabel(name: string, tool: AnalysisId | null, percent = true): string {
  // "Depth (µm)" of a run of files with no pixel size reads "Depth (px)"; the table itself keeps its column
  if (Object.hasOwn(COLUMN_WORDS, name)) return shownUnits(COLUMN_WORDS[name]!);
  const summary = summaryColumn(name, tool);
  if (summary) {
    const label = `${metricInfo(summary.measure, tool).label}, ${SUMMARY_STATS[summary.stat]}`;
    // a count has no unit; the others are in the measure's
    return summary.stat === "count" ? label : columnLabel(summary.measure, tool, percent).replace(metricInfo(summary.measure, tool).label, label);
  }
  const info = metricInfo(name, tool);
  // one form of a name with its unit, as the board says it: "Viability (by area, %)", never "(by area) (%)" (r14 walk-3 N12)
  if (info.format === "percent") return percent ? labelWithUnit(info.label, "%") : info.label;
  return info.format === "number" ? labelWithUnit(info.label, info.unit) : info.label;
}

/** The pickers' names for a table's columns: each column the dictionary knows, in words ("group" → "Condition"); any other keeps its own name. */
export function pickerLabels(columns: readonly string[], tool: AnalysisId | null): Record<string, string> {
  return Object.fromEntries(columns.filter((c) => knownColumn(c, tool)).map((c) => [c, columnLabel(c, tool, false)]));
}

const MINUS = "−";

/** A stack's role in a run's tables, in words: a sample the tests count, or an extra field drawn beside them. */
export const ROLE_WORDS: Record<string, string> = { [ROLE.primary]: "Sample", [ROLE.aux]: "Extra field" };

/** How a score paired an image with its ground truth (validation.csv's `paired_by`), in words. */
const PAIRED_WORDS: Record<string, string> = { name: "By name", stem: "By the shared part of their names", position: "By order in the folder" };

/** The settings a run writes as their machine values, in the words the settings show them. */
const VALUE_WORDS: Record<string, string> = { first_slice: "First slice", auto: "Detected automatically", otsu: "Otsu", triangle: "Triangle", li: "Li" };

/** Where a stack's voxel size came from, per axis ("z:file,y:file,x:file"), in words: "From the file", or by axis
    ("z: none in the file (1 µm assumed); y/x: from the file"). */
export function voxelSourceText(v: string): string {
  const parts = v.split(",").map((p) => p.split(":"));
  if (parts.some((p) => p.length !== 2)) return v;
  const words: Record<string, string> = { file: "from the file", default: "none in the file (1 µm assumed)", user: "given by you" };
  const bySource = new Map<string, string[]>();
  for (const [axis, src] of parts) bySource.set(src!, [...(bySource.get(src!) ?? []), axis!]);
  const said = (src: string) => words[src] ?? src;
  if (bySource.size === 1) {
    const only = said([...bySource.keys()][0]!);
    return `${only.charAt(0).toUpperCase()}${only.slice(1)}`;
  }
  return [...bySource].map(([src, axes]) => `${axes.join("/")}: ${said(src)}`).join("; ");
}

/** A test's correction family (`stats_omnibus` / `stats` `family`) in the board's words. */
const FAMILY_WORDS: Record<string, string> = { main: "Main (corrected together)" };

/** "Switched on for this run" as a family's name. */
const SWITCHED = `${SWITCHED_ON.charAt(0).toUpperCase()}${SWITCHED_ON.slice(1)}`;

/**
 * The secondary family of a row's measure (`metric`) as Methods names it (`secondaryNoun`): the analysis's own secondary
 * measure (`secondary_built_in`), or one switched on for the run; "Secondary" when the analysis is not known yet.
 */
export function familyText(v: string, analysis?: Analysis, metric?: Scalar, correction?: Scalar): string {
  // a family of one test corrects nothing together: "Main" beside "none (single test; q = p)" (r15 paper T3)
  if (v === "main" && typeof correction === "string" && /^none\b/i.test(correction)) return "Main";
  if (v !== SECONDARY) return FAMILY_WORDS[v] ?? v;
  if (!analysis) return `Secondary (${SEPARATELY})`;
  const own = analysis.secondary_built_in === true && typeof metric === "string" && (analysis.secondary_metrics ?? []).includes(metric);
  return own ? `Secondary measure (${SEPARATELY})` : `${SWITCHED} (${SEPARATELY})`;
}

/** The counting methods a Live/Dead run records (`viability._COUNTERS`), as its settings (`catalog.COUNT_LABELS`) and its
    measures ("Live cells (separate blobs)") name them: one name per method (r13 walk-3 R13-6). */
const COUNT_WORDS: Record<string, string> = { cc: "Separate blobs", watershed: "Blobs split", maxima: "Bright peaks" };
const COUNT_METHOD = /^(count_method(_live|_dead)?|regime_method)$/;
const COUNT_REASON = /^(count_reason_(live|dead)|regime_reason)$/;

/** Why a counting method suits an image (`viability.choose_count_method`'s reason), in the settings' words, not the library's. */
export function countReasonText(v: string): string {
  const clean = /^clean \(SNR ([\d.]+)\) and crowded \(peaks\/CC ([\d.]+)\)$/.exec(v);
  if (clean) return `Clean (signal-to-noise ${clean[1]}) and crowded (${clean[2]} bright peaks per blob): bright peaks count crowded cells`;
  const low = /^low SNR \(([\d.]+)\)\s*[—-]\s*CC is noise-robust$/.exec(v);
  if (low) return `Low signal-to-noise (${low[1]}): separate blobs resist noise`;
  const robust = /^defaulting to robust CC \(SNR ([\d.]+), crowding ([\d.]+)\)$/.exec(v);
  if (robust) return `Separate blobs suit this image: signal-to-noise ${robust[1]}, crowding ${robust[2]}`;
  return v === "no cells detected" ? "No cells found" : v;
}

/** A Scheirer–Ray–Hare source in words: "material:day" → "material and day together". */
export const sourceText = (source: string) => (source.includes(":") ? `${source.split(":").join(" and ")} together` : source);

/**
 * The bootstrap's settings that every row repeats, as one phrase: "Percentile bootstrap of the
 * median, 5,000 resamples, 95%"; null when the table does not have them.
 */
export function bootstrapPhrase(facts: Record<string, Scalar | undefined>): string | null {
  if (facts.method === undefined || facts.n_boot === undefined) return null;
  const method = String(facts.method);
  const of = facts.agg !== undefined && facts.agg !== null ? ` of the ${String(facts.agg)}` : "";
  const resamples = typeof facts.n_boot === "number" ? `, ${facts.n_boot.toLocaleString("en-GB")} resamples` : "";
  const level = typeof facts.ci === "number" ? `, ${Math.round(facts.ci * 100)}%` : "";
  const seed = facts.seed !== undefined && facts.seed !== null ? `, seed ${String(facts.seed)}` : "";
  return `${method.charAt(0).toUpperCase()}${method.slice(1)}${of}${resamples}${level}${seed}`;
}

/** A correction as the commands write it, in words: the en dash in Benjamini–Hochberg, "1 measure" not "1 metrics". */
export const correctionText = (v: string) =>
  v
    .replace("Benjamini-Hochberg", "Benjamini–Hochberg")
    .replace(/across (\d+) stratum x metric x group-pair tests/, (_, n: string) => `across ${n} tests (stratum × measure × condition pair)`)
    .replace(/across (\d+) metric x group-pair tests/, (_, n: string) => `across ${n} tests (measure × condition pair)`)
    .replace(/across (\d+) window x group-pair tests/, (_, n: string) => `across ${n} tests (window × condition pair)`)
    // any other family's grid ("switched-on measure x group-pair tests") in the same words, never ASCII "x" (r13 paper N18)
    .replace(/across (\d+) (.+?) x group-pair tests/, (_, n: string, noun: string) => `across ${n} tests (${noun} × condition pair)`)
    .replace(/across (\d+) metrics?/, (_, n: string) => `across ${n} measure${n === "1" ? "" : "s"}`)
    // one noun for a pair everywhere: "condition pair", never "group pairs" beside it (r13 corr, r12 L9)
    .replace(/across (\d+) group pairs/, "across $1 condition pairs")
    .replace(/across 1 (test|window|measure|source|pair)s\b/, "across 1 $1");

export { testText } from "@/lib/methods";

/** A cell for display: p and q to two significant figures, δ signed, a measure's name in words, true minus signs. */
/** The decimals a column of measured values is shown with, all alike: its smallest value's three
    significant figures, at most 3 decimals, so no value reads coarser than the board writes it ("101.0" beside
    "88.1", never "101" beside "88": r13 walk-6 M6b); undefined when a value is tiny or huge (each keeps its
    scientific form) or there is none. */
export function columnDecimals(values: readonly number[]): number | undefined {
  const finite = values.filter((v) => Number.isFinite(v) && v !== 0).map(Math.abs);
  if (finite.length === 0 || finite.some((a) => a < 1e-3 || a >= 1e7)) return undefined;
  const least = Math.min(...finite);
  return least >= 100 ? 0 : least >= 10 ? 1 : least >= 1 ? 2 : 3;
}

/** A table column's decimals (`columnDecimals`), or `SCIENTIFIC` for a column of values below 1 some of which are tiny:
    every one of them then in scientific notation, never "6.70×10⁻⁴" beside "0.00157" (r14 walk-6 L25). */
export const SCIENTIFIC = -1;
export function tableDecimals(values: readonly number[], column?: Column, tool: AnalysisId | null = null): number | undefined {
  if (column && isAngle(column, tool)) return ANGLE_DECIMALS;
  const finite = values.filter((v) => Number.isFinite(v) && v !== 0).map(Math.abs);
  return finite.some((a) => a < 1e-3) && finite.every((a) => a < 1) ? SCIENTIFIC : columnDecimals(values);
}

/** An angle and its spread in degrees, at one decimal in every row: never "0.00160" and "3.70120" beside "90.0" and
    "4.1" because one condition's mean lies near 0° (r15 ood N14). */
const ANGLE_DECIMALS = 1;

/** Whether a column holds an angle (`circular`) or a condition summary of one, its count aside. */
function isAngle(column: Column, tool: AnalysisId | null): boolean {
  const summary = summaryColumn(column.name, tool);
  if (summary) return summary.stat !== "count" && !!metricInfo(summary.measure, tool).circular;
  return !!metricInfo(column.name, tool).circular;
}

/** `n` with exactly `decimals` decimals, grouped from 10,000 up, with the real minus. */
const fixedText = (n: number, decimals: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: Math.abs(n) >= 10000 }).replace(/^-/, MINUS);

/** What a number column's values are multiplied by on screen: 100 for a share, shown in % as the board
    shows it (a condition summary's statistic of one too, its count aside); else 1. */
export function shownScale(column: Column, tool: AnalysisId | null): number {
  const summary = summaryColumn(column.name, tool);
  if (summary && summary.stat !== "count" && metricInfo(summary.measure, tool).format === "percent") return 100;
  return !Object.hasOwn(COLUMN_WORDS, column.name) && metricInfo(column.name, tool).format === "percent" ? 100 : 1;
}

/** Another cell of the same row, by its column's name (a fit's R² beside its "Fit accepted"). */
export type RowCell = (name: string) => Scalar | undefined;

/** Columns that are 1 or 0 for yes or no: a fit accepted, a window fully imaged. */
const YES_NO = /^(lambda_fit_ok|window_complete(_.+)?)$/;

/** A fit's "accepted" flag in words, with why not from its row: "No: R² 0.81", "Beyond the stack (> 475.2 µm)". */
function fitAcceptedText(v: number, row: RowCell | undefined): string {
  if (v === 1) return "Yes";
  const bound = asFiniteScalar(row?.("lambda_bound_um"));
  const censored = row?.("lambda_censored");
  if (censored === "above" && bound !== null) return shownUnits(`Beyond the stack (> ${formatNumber(bound)} µm)`);
  if (censored === "below" && bound !== null) return shownUnits(`Within one z-step (< ${formatNumber(bound)} µm)`);
  const r2 = asFiniteScalar(row?.("lambda_r_squared"));
  return r2 !== null ? `No: R² ${r2.toFixed(2)}` : "No";
}

const asFiniteScalar = (v: Scalar | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A measure valid only where its row's flag is 1 (`validWhen`, λ's accepted fit): blank where it is 0, its bound
    ("> 475.2") where its row says it lies beyond the depths sampled; null for any other cell. */
function validityText(column: Column, tool: AnalysisId | null, row: RowCell | undefined): string | null {
  const info = metricInfo(column.name, tool);
  if (!row || !info.validWhen || row(info.validWhen) !== 0) return null;
  const bound = info.censored ? asFiniteScalar(row(info.censored.bound)) : null;
  return info.censored && row(info.censored.above) === "above" && bound !== null ? `> ${formatNumber(bound)}` : "";
}

/** A cell as the table shows it. `decimals` (`tableDecimals`): the fixed decimals of its column's measured values, or all scientific;
    `row`: the other cells of its row, for a cell whose words depend on them (a fit's flag and its λ). */
export function cellText(v: Scalar | undefined, column: Column, tool: AnalysisId | null, decimals?: number, row?: RowCell, analysis?: Analysis): string {
  const n = typeof v === "number" && Number.isFinite(v) ? v : null;
  if (n !== null && column.name === "lambda_fit_ok") return fitAcceptedText(n, row);
  if (n !== null && YES_NO.test(column.name)) return n === 1 ? "Yes" : "No";
  const valid = validityText(column, tool, row);
  if (valid !== null) return valid;
  if (n !== null && ["p", "q", "p_value", "q_value", "bias_p", "smallest_p"].includes(column.name)) return statText(n);
  if (n !== null && column.name === "cliffs_delta") return deltaText(n);
  // Mann–Whitney U counts pairs: a whole number or a half, never "2.00" beside "0"
  if (n !== null && (column.name === "U" || column.name === "u")) return uText(n);
  // so is a statistic column's Jonckheere–Terpstra J or U beside a ρ: "241", never "241.000" (r15 paper N24)
  if (n !== null && column.name === "statistic" && /^(Jonckheere|Mann)/.test(String(row?.("test") ?? ""))) return uText(n);
  if (["metric", "reference", "method_a", "method_b"].includes(column.name) && typeof v === "string" && v) return metricInfo(v, tool).label;
  if (column.name === "correction" && typeof v === "string") return correctionText(v);
  // the tests' shorthand for a group below the minimum n ("n<2"), in words
  if (column.name === "reason" && typeof v === "string") return v.replace(/\bn<(\d+)/g, "fewer than $1 samples");
  // a depth window as the board names it ("0–100 µm"), never its file label ("0_100um")
  if (column.name === "window" && typeof v === "string" && v) return shownUnits(windowTitle(v));
  if (COUNT_METHOD.test(column.name) && typeof v === "string") return COUNT_WORDS[v] ?? v;
  if (COUNT_REASON.test(column.name) && typeof v === "string") return countReasonText(v);
  if (column.name === "test" && typeof v === "string") return testText(v);
  if (column.name === "role" && typeof v === "string") return ROLE_WORDS[v] ?? v;
  if (column.name === "family" && typeof v === "string") return familyText(v, analysis, row?.("metric"), row?.("correction"));
  if (column.name === "voxel_size_source" && typeof v === "string") return voxelSourceText(v);
  if (column.name === "paired_by" && typeof v === "string") return PAIRED_WORDS[v] ?? v;
  if (typeof v === "string" && Object.hasOwn(VALUE_WORDS, v) && column.type === "text") return VALUE_WORDS[v]!;
  if (column.name === "source" && typeof v === "string") return sourceText(v);
  if (column.name === "measure" && typeof v === "string" && v) return COLUMN_WORDS[v] ?? v;
  if (n !== null && column.name === "ci") return `${Math.round(n * 100)}%`;
  // a fit's R² at its two decimals, as every view gives it: a fit of no use is 0.00, never −0.0000000536 (r14 ood L7)
  if (n !== null && column.name === "lambda_r_squared") return metricValue(metricInfo(column.name, tool), n).value.replace(/^-/, MINUS);
  // the file keeps "<0-based index> (<name>)"; the screen names the channel as the menus do
  if (column.name === "channel_used") return channelUsed(v) ?? formatCell(v, column);
  // a share in %, as the board shows it (the file keeps the fraction); a measured value, at its column's decimals when given
  const scale = shownScale(column, tool);
  if (n !== null && !column.integer && decimals === SCIENTIFIC) return n === 0 ? "0" : sciText(n * scale, 2);
  if (n !== null && !column.integer && decimals !== undefined) return fixedText(n * scale, decimals);
  if (n !== null && scale !== 1) return formatNumber(n * scale).replace(/^-/, MINUS);
  const text = formatCell(v, column);
  return column.type === "number" ? text.replace(/^-/, MINUS) : text;
}

/** The columns with no value in any row (e.g. a window column of a run without windows). */
export const emptyColumns = (columns: readonly Column[], rows: readonly Scalar[][]): Set<number> =>
  new Set(columns.filter((c) => rows.every((r) => r[c.index] === null || r[c.index] === undefined || r[c.index] === "")).map((c) => c.index));

/** Columns that hold values but say nothing a reader needs, so they start hidden: a count of partial samples that is 0
    in every row (r12 paper L10); a per-channel counting reason that only repeats the consensus mode beside the
    chooser's own reason, so Per stack has one "why" column (r12 walk-4 N10); "Sample or extra field" when every row is a
    sample (r13 walk-3 R13-16). */
export function quietColumns(columns: readonly Column[], rows: readonly Scalar[][]): Set<number> {
  const all = (c: Column, ok: (v: Scalar | undefined) => boolean) => rows.length > 0 && rows.every((r) => ok(r[c.index]));
  const chooser = columns.some((c) => c.name === "regime_reason");
  const quiet = (c: Column) =>
    (c.name === "n_partial" && all(c, (v) => v === 0)) ||
    (c.name === "role" && all(c, (v) => v === ROLE.primary)) ||
    (chooser && /^count_reason_(live|dead)$/.test(c.name) && all(c, (v) => v === CONSENSUS_REASON || v === "" || v === null));
  return new Set(columns.filter(quiet).map((c) => c.index));
}

/** The reason a consensus count gives for every stack (`viability.py`): said by its mode, never a reason of its own. */
const CONSENSUS_REASON = "every counting method run; the viability is their median";

/** The tables this app's runs write, in words, by file name as a run folder lists it ("plots/omnibus.csv"). */
export type FileLabels = Readonly<Record<string, string>>;

/** Every table the catalog names: an analysis's by its `output_labels` (by role), a command's by its outputs' titles;
    where both name one file, the analysis's words. */
export function fileLabels(catalog: readonly Pick<Analysis, "id" | "outputs" | "output_labels">[] | undefined, commands: readonly { outputs: readonly Pick<CommandOutput, "file" | "title">[] }[] = [], tool: string | null = null): FileLabels {
  const ofCommands = commands.flatMap((c) => c.outputs.map((o) => [o.file, o.title] as const));
  const labelled = (a: Pick<Analysis, "outputs" | "output_labels">) => Object.entries(a.outputs).flatMap(([role, file]) => (a.output_labels?.[role] ? [[file, a.output_labels[role]] as const] : []));
  // a file two analyses write ("per_file.csv": "Per stack", or "Per image" for single 2D images) takes the run's own
  // analysis's words (`tool`), else the first analysis's in the catalog's order
  const others = (catalog ?? []).filter((a) => a.id !== tool).reverse();
  const own = (catalog ?? []).filter((a) => a.id === tool);
  return Object.fromEntries([...ofCommands, ...others.flatMap(labelled), ...own.flatMap(labelled)]);
}

/** A run file in words: "Per stack", "Run settings" (`labels`, from `fileLabels`); any other file by its own name, without its folder. */
export function fileLabel(name: string, labels: FileLabels = {}): string {
  if (name === RUN_RECORD) return "Run settings";
  const base = name.split("/").pop() ?? name;
  return labels[name] ?? labels[base] ?? base;
}
