// A table column's name in words, with its unit ("Typical diameter (µm)", "Condition"): the one
// dictionary the Results tables, the Record and Methods read, so lib never reaches into a screen for it.

import type { AnalysisId } from "@/api/types";
import { CI_WORDS, PROFILE_AXES } from "./copy";
import { labelWithUnit, metricInfo, shownUnits } from "./metrics";

/** Power's pilot samples, each group's (n_pilot_a, n_pilot_b), and as one heading over both. */
export const PILOT_SAMPLES = "Pilot samples";/** Columns of the run's tables that are not measures. */
export const COLUMN_WORDS: Record<string, string> = {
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
  f1_iou50_90: "Strict mean F1 (IoU 0.5–0.9)",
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
