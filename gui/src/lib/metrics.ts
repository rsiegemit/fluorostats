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
}

const count = (label: string, help: string): MetricInfo => ({ label, format: "number", digits: 0, help });

// "<analysis>:<column>" only where an analysis writes a column under a name
// another analysis uses for something else (domains' volume_fraction).
const METRICS: Record<string, MetricInfo> = {
  // Find rounded structures (domains)
  n_domains: count("Structures found", "Structures counted in the analysed volume."),
  n_domains_large: count("Large structures", "Counted by equivalent-sphere diameter."),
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
  // Live/Dead viability
  viability_area: { label: "Viability (by area)", format: "percent", help: "Live area as a share of live plus dead area on the projection." },
  live_cov_frac: { label: "Live coverage", format: "percent", help: "Share of the projected field covered by live signal." },
  live_density_permm2: { label: "Live cells per mm²", format: "number", help: "Live cells counted per square millimetre of field." },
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
