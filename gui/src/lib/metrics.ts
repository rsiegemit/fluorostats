// The one dictionary of output columns in a biologist's words: label, unit,
// format and help for every per-stack column the interface shows, keyed by the
// batch drivers' own column names. The live preview, the run summary, the
// contrasts and the Methods prose all read their wording here.

import type { AnalysisId, Scalar } from "@/api/types";
import { asFinite, fmtFold, fmtNumber, fmtPercent } from "./format";

export type ValueFormat = "number" | "percent" | "fold";

export interface MetricInfo {
  label: string;
  unit?: string;
  format: ValueFormat;
  /** Decimals to show (fewest that make sense when absent). */
  digits?: number;
  /** What the metric means, in a sentence a biologist would use. */
  help: string;
  /** One column per AUC window (`<column>_<window label>`). */
  perWindow?: boolean;
  /** A record of the run (calibration, a yes/no flag), not a measurement: not offered as a chart. */
  bookkeeping?: boolean;
}

const count = (label: string, help: string): MetricInfo => ({ label, format: "number", digits: 0, help });
const record = (label: string, help: string, unit?: string): MetricInfo => ({ label, unit, format: "number", help, bookkeeping: true });
const share = (label: string, help: string): MetricInfo => ({ label, format: "percent", help });

// "<analysis>:<column>" only where an analysis writes a column under a name
// another analysis uses for something else (domains' volume_fraction).
const METRICS: Record<string, MetricInfo> = {
  // Find rounded structures (domains)
  n_domains: count("Structures found", "Structures counted in the analysed volume."),
  n_domains_large: count("Large structures", "Counted by equivalent-sphere diameter."),
  n_domains_untruncated: count("Structures fully inside", "Structures that do not touch the edge of the stack; the size and shape medians use only these."),
  density_large_per_mm3: { label: "Large structures per mm³", format: "number", help: "Large structures counted per cubic millimetre of usable gel." },
  usable_volume_mm3: {
    label: "Analysed gel volume",
    unit: "mm³",
    format: "number",
    help: "Volume of gel with enough tracer signal to analyse; counts and densities are per this volume.",
  },
  depleted_fraction: share("Share of gel darker than around it", "Volume darker than the surrounding gel (tracer kept out), as a share of the analysed gel volume."),
  volume_weighted_eq_diameter_um: {
    label: "Volume-weighted diameter",
    unit: "µm",
    format: "number",
    help: "Equivalent-sphere diameter averaged with each structure weighted by its volume, so large structures count more.",
  },
  median_elongation: { label: "Elongation", format: "number", digits: 2, help: "Median ratio of each structure's longest to shortest axis: 1 is round, higher is stretched." },
  median_depth_um: { label: "Typical depth", unit: "µm", format: "number", help: "Median depth of the structures' centres below the gel surface." },
  volume_weighted_enrichment: {
    label: "Brightness inside vs outside, volume-weighted",
    format: "fold",
    help: "Each structure's mean intensity divided by the gel just around it, averaged with large structures counting more.",
  },
  mean_intensity_domain: { label: "Intensity inside structures", format: "number", help: "Mean blank-subtracted intensity of every voxel inside a structure." },
  mean_intensity_matrix: { label: "Intensity of surrounding gel", format: "number", help: "Mean blank-subtracted intensity of the gel outside the structures." },
  clark_evans_R: {
    label: "Spacing pattern (Clark–Evans R)",
    format: "number",
    digits: 2,
    help: "Below 1 the structures cluster together, about 1 is random, above 1 they are evenly spaced.",
  },
  // one row per structure (domains_per_domain.csv), and inside vs surrounding gel with depth (domains_depth_partition.csv)
  eq_diameter_um: { label: "Diameter", unit: "µm", format: "number", help: "Equivalent-sphere diameter: the diameter of a sphere with the structure's volume." },
  mean_domain: { label: "Inside structures", format: "number", help: "Mean blank-subtracted intensity inside structures at this depth." },
  mean_matrix: { label: "Surrounding gel", format: "number", help: "Mean blank-subtracted intensity of the gel outside structures at this depth." },
  mean_depleted: { label: "Darker than around it", format: "number", help: "Mean blank-subtracted intensity of gel darker than its surroundings at this depth." },
  density_per_mm3: { label: "Structures per mm³", format: "number", help: "Structures counted per cubic millimetre of usable gel." },
  "domains:volume_fraction": { label: "Share of gel volume", format: "percent", help: "Volume inside structures, as a share of the analysed gel volume." },
  median_eq_diameter_um: {
    label: "Typical diameter",
    unit: "µm",
    format: "number",
    help: "Median equivalent-sphere diameter of the structures that lie fully inside the stack.",
  },
  median_sphericity: { label: "Roundness", format: "number", digits: 2, help: "Median sphericity: 1 is a perfect sphere." },
  median_enrichment: {
    label: "Brightness inside vs outside",
    format: "fold",
    help: "Median of each structure's mean intensity divided by the gel just around it.",
  },
  domain_matrix_ratio: {
    label: "Domain/matrix intensity ratio",
    format: "fold",
    help: "Mean intensity of all structures divided by the mean of all surrounding gel (blank subtracted).",
  },
  usable_depth_um: { label: "Usable depth", unit: "µm", format: "number", help: "Deepest slice with enough tracer signal to analyse." },
  nn_distance_um: {
    label: "Nearest-neighbour spacing",
    unit: "µm",
    format: "number",
    help: "Mean centre-to-centre distance to the closest other structure.",
  },
  // Dye penetration with depth
  auc_normalized: {
    label: "Normalised AUC",
    unit: "µm",
    format: "number",
    help: "Area under the surface-normalised curve over this depth window: depth-weighted dye amount, in µm of surface-equivalent signal.",
    perWindow: true,
  },
  lambda_um: {
    label: "Penetration constant λ",
    unit: "µm",
    format: "number",
    help: "Depth at which the signal falls to 1/e (37 %) of its surface value, from an exponential fit. Missing where the fit was not accepted.",
  },
  auc_absolute: {
    label: "Absolute AUC",
    format: "number",
    help: "Area under the background-subtracted curve over this depth window: the total dye signal, in intensity × µm.",
    perWindow: true,
  },
  window_covered_um: { label: "Depth covered", unit: "µm", format: "number", help: "How much of this depth window the stack actually reaches.", perWindow: true },
  window_complete: { ...record("Window fully imaged", "1 when the stack reaches the end of this depth window, 0 when it stops short."), perWindow: true },
  lambda_r_squared: {
    label: "Fit quality (R²)",
    format: "number",
    digits: 3,
    help: "How closely the exponential fit follows the profile: 1 is perfect. Fits below the run's threshold are not accepted.",
  },
  lambda_rmse: { label: "Fit error (RMSE)", format: "number", help: "Typical distance between the profile and the exponential fit, in intensity units." },
  lambda_I0: { label: "Fitted surface intensity", format: "number", help: "The exponential fit's intensity at the surface." },
  lambda_offset: { label: "Fitted floor", format: "number", help: "The exponential fit's constant floor, when the fit includes one." },
  lambda_fit_ok: record("Fit accepted", "1 when the exponential fit was accepted, 0 when it was not."),
  max_depth_um: { label: "Depth imaged", unit: "µm", format: "number", help: "Depth of the deepest slice below the surface." },
  surface_intensity_subtracted: {
    label: "Surface intensity",
    format: "number",
    help: "Background-subtracted intensity at the surface: the value the normalised curve is divided by.",
  },
  surface_offset_um: { label: "Surface offset", unit: "µm", format: "number", help: "How far below the first slice the detected gel surface lies, on average." },
  surface_censored_fraction: share("Surface not found", "Share of the field where no gel surface was detected; those pixels are left out of the profile."),
  voxel_z_um: record("Slice spacing", "Distance between z slices.", "µm"),
  n_slices: record("Slices", "Number of z slices in the stack."),
  // Live/Dead viability
  viability_area: { label: "Viability (by area)", format: "percent", help: "Live area as a share of live plus dead area on the projection." },
  live_cov_frac: { label: "Live coverage", format: "percent", help: "Share of the projected field covered by live signal." },
  live_density_permm2: { label: "Live cells per mm²", format: "number", help: "Live cells counted per square millimetre of field." },
  dead_cov_frac: share("Dead coverage", "Share of the projected field covered by dead signal."),
  viability_count_consensus: share("Viability (by count)", "Live cells as a share of all counted cells, the middle value of the counting methods."),
  viability_count_spread: share(
    "Counting disagreement",
    "Range of viability between the counting methods: a large value means the counting choice matters for these images.",
  ),
  n_live: count("Live cells", "Live cells counted with the chosen counting method."),
  n_dead: count("Dead cells", "Dead cells counted with the chosen counting method."),
  n_live_cc: count("Live cells (separate blobs)", "Live cells counted as separate connected blobs."),
  n_dead_cc: count("Dead cells (separate blobs)", "Dead cells counted as separate connected blobs."),
  viability_cc: share("Viability (separate blobs)", "Viability by count, cells counted as separate connected blobs."),
  n_live_watershed: count("Live cells (blobs split)", "Live cells counted after splitting touching cells (watershed)."),
  n_dead_watershed: count("Dead cells (blobs split)", "Dead cells counted after splitting touching cells (watershed)."),
  viability_watershed: share("Viability (blobs split)", "Viability by count, touching cells split apart (watershed)."),
  n_live_maxima: count("Live cells (bright peaks)", "Live cells counted as local brightness peaks."),
  n_dead_maxima: count("Dead cells (bright peaks)", "Dead cells counted as local brightness peaks."),
  viability_maxima: share("Viability (bright peaks)", "Viability by count, cells counted as local brightness peaks."),
  live_frac_mip: share("Live coverage, 3D then projected", "Share of the field covered by live cells when the stack is segmented in 3D and then projected."),
  live_frac_3d: share("Live volume fraction (3D)", "Share of the stack's volume segmented as live."),
  overestimate_mip: {
    label: "Projection overstatement",
    format: "fold",
    help: "Projected live coverage divided by the 3D live volume fraction: how much a flat projection inflates coverage (1× means not at all).",
  },
  regime_snr: {
    label: "Signal-to-noise",
    format: "number",
    digits: 1,
    help: "Estimated signal-to-noise of the image; the counting method is picked from this and the crowding.",
  },
  regime_crowding: { label: "Crowding", format: "number", digits: 2, help: "Brightness peaks per connected blob: well above 1 means cells touch and merge into blobs." },
  px_um: record("Pixel size", "Width of one pixel.", "µm"),
  n_z: record("Slices", "Number of z slices in the stack."),
  n_xy: record("Image width", "Width of the image in pixels.", "px"),
  fov_mm2: record("Field area", "Area of the imaged field.", "mm²"),
  // 3D network and coverage, 2D coverage
  volume_fraction: { label: "Volume fraction", format: "percent", help: "Share of the stack's voxels counted as signal." },
  area_fraction: { label: "Area fraction", format: "percent", help: "Share of the image counted as signal." },
  n_components: count("Separate pieces", "Separate connected objects found."),
  largest_component_fraction: {
    label: "In the largest piece",
    format: "percent",
    help: "Share of all signal in the single largest connected object; near 100 % means one network.",
  },
  euler_number: count("Euler number", "Topology: pieces minus loops plus cavities. Strongly negative means a highly looped network."),
  total_length_um: { label: "Network length", unit: "µm", format: "number", help: "Total centre-line (skeleton) length of the network." },
  n_branches: count("Branches", "Skeleton branches."),
  n_junction_nodes: count("Junctions", "Branch points where three or more branches meet (as AngioTool and AnalyzeSkeleton count them)."),
  n_junctions: count("Junction-to-junction branches", "Branches that connect two junctions."),
  mean_branch_length_um: { label: "Mean branch length", unit: "µm", format: "number", help: "Average skeleton branch length." },
  coverage_tile_cv: {
    label: "Coverage unevenness",
    format: "number",
    digits: 2,
    help: "Tile-to-tile coefficient of variation (CV) of coverage: 0 means evenly filled, higher is patchier.",
  },
  coverage_morans_i: {
    label: "Coverage clustering",
    format: "number",
    digits: 2,
    help: "Moran's I of coverage: above 0 is patchy, near 0 is random, below 0 is evenly spread.",
  },
  mean_cluster_area_um2: { label: "Mean cluster area", unit: "µm²", format: "number", help: "Average area of one cluster." },
  // Object counts of the 3D and 2D runs (Count objects)
  n_objects: count("Objects counted", "Separate objects (for example nuclei) in the signal, after touching ones were split when that was set."),
  object_density_per_mm3: { label: "Objects per mm³", format: "number", help: "Objects counted per cubic millimetre of the stack." },
  object_density_per_mm2: { label: "Objects per mm²", format: "number", help: "Objects counted per square millimetre of the image." },
  "quant3d:median_eq_diameter_um": {
    label: "Typical object diameter",
    unit: "µm",
    format: "number",
    help: "Median diameter of a sphere with each object's volume.",
  },
  "quant2d:median_eq_diameter_um": {
    label: "Typical object diameter",
    unit: "µm",
    format: "number",
    help: "Median diameter of a circle with each object's area.",
  },
  median_cluster_area_um2: { label: "Median cluster area", unit: "µm²", format: "number", help: "Middle value of the cluster areas." },
  mean_cluster_area_px: { label: "Mean cluster area", unit: "px", format: "number", help: "Average area of one cluster, in pixels." },
  median_cluster_area_px: { label: "Median cluster area", unit: "px", format: "number", help: "Middle value of the cluster areas, in pixels." },
  replicate: record("Replicate", "The file's number within its condition."),
};

/** "mean_cluster_area_px" → "Mean cluster area (px)": the words of a column the dictionary does not know. */
export function humanise(key: string): string {
  const units: Record<string, string> = { um: "µm", um2: "µm²", um3: "µm³", mm3: "mm³", px: "px", pct: "%" };
  const parts = key.split("_");
  const last = parts[parts.length - 1] ?? "";
  const unit = units[last];
  const words = (unit ? parts.slice(0, -1) : parts).join(" ");
  const text = words.charAt(0).toUpperCase() + words.slice(1);
  return unit ? `${text} (${unit})` : text;
}

/** A column in words: the analysis's own meaning first, then the shared one, else humanised. */
export function metricInfo(column: string, analysis?: AnalysisId | null): MetricInfo {
  const known = (analysis && METRICS[`${analysis}:${column}`]) || METRICS[column];
  return known ?? { label: humanise(column), format: "number", help: "" };
}

/** A per-sample column's metric; a per-window column ("auc_absolute_0_100um") is read as its metric and window label. */
export function columnMetric(column: string, analysis?: AnalysisId | null): { info: MetricInfo; window: string | null } {
  if ((analysis && METRICS[`${analysis}:${column}`]) || METRICS[column]) return { info: metricInfo(column, analysis), window: null };
  const base = Object.keys(METRICS).find((k) => METRICS[k]!.perWindow && column.startsWith(`${k}_`));
  return base ? { info: METRICS[base]!, window: column.slice(base.length + 1) } : { info: metricInfo(column, analysis), window: null };
}

/** A value in its metric's format: the number, and the unit to show beside it ("%" for a share). */
export function metricValue(info: MetricInfo, v: Scalar | undefined): { value: string; unit?: string } {
  const x = asFinite(v);
  if (info.format === "percent") return { value: fmtPercent(x, info.digits).replace(" %", ""), unit: "%" };
  if (info.format === "fold") return { value: fmtFold(x, info.digits), unit: info.unit };
  return { value: fmtNumber(x, info.digits), unit: info.unit };
}

/** A label inside a sentence: "Penetration constant λ" → "penetration constant λ"; acronyms stay ("AUC"). */
export function inProse(label: string): string {
  const second = label.charAt(1);
  return second && second === second.toUpperCase() && second !== second.toLowerCase() ? label : label.charAt(0).toLowerCase() + label.slice(1);
}
