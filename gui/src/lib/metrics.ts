// The one dictionary of output columns in a biologist's words: label, unit,
// format and help for every per-stack column the interface shows, keyed by the
// batch drivers' own column names. The live preview, the run summary, the
// contrasts and the Methods prose all read their wording here.

import type { AnalysisId, Scalar } from "@/api/types";
import { asFinite, fmtFold, fmtPercent, fmtValue } from "./format";
import { windowTitle } from "./windows";

export type ValueFormat = "number" | "percent" | "fold";

export interface MetricInfo {
  label: string;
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
  /** An angle that wraps round: 180 for an axis (10° and 190° are the same line), 360 for a direction. Charted round, not on a line. */
  circular?: 180 | 360;
  /** The column (of the same row) that is 1 where this value is valid, e.g. an accepted fit; elsewhere the value is missing, as the run's own summaries and tests count it. */
  validWhen?: string;
  /** Why a value is missing, in the few words under a condition ("no accepted fit"; default "no value"). */
  missingWhy?: string;
  /** The columns (of the same row) saying a missing value is right-censored, not absent: `above` reads "above" where the value lies beyond `bound` (e.g. λ longer than the stack is deep). */
  censored?: { above: string; bound: string };
}

const count = (label: string, help: string): MetricInfo => ({ label, format: "number", digits: 0, help });
const record = (label: string, help: string, unit?: string): MetricInfo => ({ label, unit, format: "number", help, bookkeeping: true });
const share = (label: string, help: string): MetricInfo => ({ label, format: "percent", help });
const num = (label: string, help: string, unit?: string, digits?: number): MetricInfo => ({ label, unit, format: "number", help, digits });
const ratio = (label: string, help: string): MetricInfo => num(label, help, undefined, 2);
const angle = (label: string, help: string, circular: 180 | 360): MetricInfo => ({ ...num(label, help, "°", 0), circular });
// point_patterns.MIN_POINTS: below it the point-pattern statistics are not reported (too few for a pattern)
const FEW_CENTRES = "fewer than 10 objects";

// The quant commands' opt-in per-file columns (report.OPTIONAL_METRICS, quant3d
// --densities) and objects.csv's per-object columns.
const QUANT_OPTIONAL: Record<string, MetricInfo> = {
  // Measure object shape (2D)
  "quant2d:median_elongation": ratio("Object elongation", "Median ratio of each object's longest to shortest axis: 1 is round, higher is stretched."),
  median_solidity: ratio(
    "Object solidity",
    "Median share of its outline each object fills (its area over that of a band stretched round it): 1 is smooth-edged, lower is ragged or notched.",
  ),
  median_major_axis_um: num("Object long axis", "Median length of the objects' longest axis.", "µm"),
  median_minor_axis_um: num("Object short axis", "Median length of the objects' shortest axis.", "µm"),
  object_orientation_order: ratio("Object alignment", "How much the objects point the same way: 0 is every direction, 1 all parallel."),
  object_mean_orientation_deg: angle("Main object direction", "The direction the objects' long axes point on average, from 0 to 180 degrees.", 180),
  // Measure object spacing
  nn_mean_distance_um: num("Nearest-neighbour distance", "Mean centre-to-centre distance from each object to the closest other object.", "µm"),
  nn_median_distance_um: num("Nearest-neighbour distance (median)", "Median centre-to-centre distance from each object to the closest other object.", "µm"),
  clark_evans_r: ratio(
    "Spacing pattern (Clark–Evans R)",
    "Nearest-neighbour distance divided by what randomly placed objects would give: below 1 the objects cluster together, about 1 is random, above 1 they are evenly spaced.",
  ),
  // Measure object spread
  object_centroid_gini: ratio("Unevenness of object spread (Gini)", "How unevenly the objects' centres fall over a grid of equal tiles: 0 is the same number in every tile, towards 1 all in a few."),
  object_centroid_cv: ratio("Variation of object spread", "Tile-to-tile coefficient of variation (CV) of the number of object centres over a grid of equal tiles: 0 is even."),
  // Measure clustering of objects (the classical point-pattern statistics)
  morisita_index: { ...ratio("Clustering of objects (Morisita)", "Morisita's index of the object centres over a grid of equal tiles: about 1 is random, above 1 clustered, below 1 evenly spread."), missingWhy: FEW_CENTRES },
  quadrat_vmr: { ...ratio("Tile count variance-to-mean", "Variance of the number of object centres per tile over its mean: about 1 is random, above 1 clustered, below 1 evenly spread."), missingWhy: FEW_CENTRES },
  lacunarity: { ...ratio("Gappiness (lacunarity)", "Gliding-box lacunarity of the object centres: 1 is evenly filled; higher means larger gaps between clusters."), missingWhy: FEW_CENTRES },
  ripley_l_minus_r_um: { ...num("Clustering at a scale (Ripley's L − r)", "Ripley's L(r) minus r, at r a tenth of the field's shorter side: above 0 the objects cluster at that scale, below 0 they keep apart.", "µm"), missingWhy: FEW_CENTRES },
  clark_evans_field: { ...ratio("Spacing over the field (Clark–Evans)", "Nearest-neighbour distance over what randomly placed objects in the whole field would give: below 1 clustered, about 1 random, above 1 evenly spaced."), missingWhy: FEW_CENTRES },
  // Position around a centre
  radial_mean_norm_radius: ratio("Distance from the centre", "Mean distance of the objects from the centre, as a share of the farthest object's: 0 is at the centre, 1 at the edge."),
  radial_r_max_um: num("Farthest object from the centre", "Distance from the centre to the farthest object: the radius the positions are measured against.", "µm"),
  angular_gini: ratio("Unevenness around the centre", "How unevenly the objects are spread by direction round the centre: 0 is evenly all round, towards 1 bunched in one arc."),
  angular_resultant_length: ratio("Lopsidedness", "How much the objects lean to one side of the centre: 0 is balanced, 1 all in one direction."),
  angular_dominant_deg: angle("Direction objects lean", "The direction, seen from the centre, the objects lean towards, from 0 to 360 degrees; it means little when lopsidedness is low.", 360),
  // Distance to a second channel
  assoc_median_distance_um: num("Distance to the second channel", "Median distance from each object's centre to the nearest signal of the second channel.", "µm"),
  assoc_mean_distance_um: num("Distance to the second channel (mean)", "Mean distance from each object's centre to the nearest signal of the second channel.", "µm"),
  assoc_fraction_within_voxel: share("Objects on the second channel", "Share of the objects whose centre lies on, or within one voxel of, the second channel's signal."),
  // Measure network texture
  texture_coherence: ratio("Signal alignment", "How much the signal runs in one direction: 0 is no preferred direction, 1 fully aligned."),
  texture_orientation_deg: angle("Main signal direction", "The direction the signal mostly runs, from 0 to 180 degrees.", 180),
  mesh_size_um: num("Mesh size", "Typical gap between strands of the network: twice the mean distance from a point in a gap to the nearest strand.", "µm"),
  // Signal spread without a threshold (3D)
  lateral_intensity_gini: ratio(
    "Signal unevenness across the field",
    "How unevenly the signal is spread over a grid of equal tiles, without a threshold: 0 is even, towards 1 concentrated in a few tiles.",
  ),
  lateral_intensity_cv: ratio("Signal variation across the field", "Tile-to-tile coefficient of variation (CV) of the signal over a grid of equal tiles, without a threshold: 0 is even."),
  depth_span_um: num("Depth with signal", "Depth range in which a slice's mean signal is at least 10 % of the brightest slice's.", "µm"),
  depth_centroid_um: num("Signal centre depth", "Average depth of the signal below the first slice, each slice weighted by its signal.", "µm"),
  depth_p25_um: num("Depth of the first quarter of signal", "Depth below the first slice above which a quarter of the signal lies.", "µm"),
  depth_p50_um: num("Depth of half the signal", "Depth below the first slice above which half of the signal lies.", "µm"),
  depth_p75_um: num("Depth of three quarters of signal", "Depth below the first slice above which three quarters of the signal lie.", "µm"),
  // Tube cross-sections (2D)
  ring_outer_area_um2: num("Tube area", "Area inside the tube's outer edge, wall and lumen together.", "µm²"),
  ring_lumen_area_um2: num("Lumen area", "Area of the open space inside the tube.", "µm²"),
  ring_wall_area_um2: num("Wall area", "Area of wall material.", "µm²"),
  ring_wall_coverage_fraction: share("Wall filled", "Share of the band between the lumen and the outer edge that wall material fills."),
  ring_outer_diameter_um: num("Outer diameter", "Diameter of a circle with the tube's outer area.", "µm"),
  ring_inner_diameter_um: num("Lumen diameter", "Diameter of a circle with the lumen's area.", "µm"),
  ring_wall_thickness_mean_um: num("Wall thickness", "Mean local thickness of the wall.", "µm"),
  ring_wall_thickness_cv: ratio("Wall thickness variation", "Coefficient of variation (CV) of the wall's local thickness: 0 is even all round, higher is uneven."),
  ring_lumen_circularity: ratio("Lumen roundness", "4π × area ÷ perimeter² of the lumen: 1 is a perfect circle."),
  ring_concentricity: ratio("Lumen centring", "How well the lumen is centred in the tube: 1 is exactly centred, lower is off-centre."),
  ring_lumen_present: record("Lumen found", "1 when a lumen was found in the cross-section, 0 when not."),
  // Densities per mm³ (3D)
  fov_volume_mm3: record("Imaged volume", "Volume of the imaged field; the densities are per this volume.", "mm³"),
  length_density_um_per_mm3: num("Network length per mm³", "Skeleton length per cubic millimetre of imaged volume, comparable across zoom levels.", "µm/mm³"),
  junction_density_per_mm3: num("Junctions per mm³", "Branch points per cubic millimetre of imaged volume, comparable across zoom levels."),
  branch_density_per_mm3: num("Branches per mm³", "Skeleton branches per cubic millimetre of imaged volume, comparable across zoom levels."),
  // one row per object (objects.csv)
  "quant3d:eq_diameter_um": num("Diameter", "Diameter of a sphere with the object's volume.", "µm"),
  "quant2d:eq_diameter_um": num("Diameter", "Diameter of a circle with the object's area.", "µm"),
  elongation: ratio("Elongation", "Ratio of the longest to the shortest axis: 1 is round, higher is stretched."),
  solidity: ratio("Solidity", "Share of its outline the object fills: 1 is smooth-edged, lower is ragged or notched."),
  orientation_deg: angle("Direction", "The direction of the object's long axis, from 0 to 180 degrees; 10° and 190° would be the same line.", 180),
  major_axis_um: num("Long axis", "Length of the object's longest axis.", "µm"),
  minor_axis_um: num("Short axis", "Length of the object's shortest axis.", "µm"),
};

/** The ring a share-per-ring column names (radial_fraction_shell_<k>, 1 = innermost), or null: as many rings as the run wrote. */
export function shellNumber(column: string): number | null {
  const m = /^radial_fraction_shell_(\d+)$/.exec(column);
  return m ? Number(m[1]) : null;
}

const shellInfo = (k: number): MetricInfo =>
  share(`Objects in ring ${k}`, `Share of the objects in ring ${k} round the centre; the rings are of equal width, from the centre (ring 1) out to the farthest object.`);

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

// "<analysis>:<column>" only where an analysis writes a column under a name
// another analysis uses for something else (domains' volume_fraction).
const METRICS: Record<string, MetricInfo> = {
  // Find rounded structures (domains)
  n_domains: count("Structures found", "Structures counted in the analysed volume."),
  n_domains_large: count("Large structures", "Counted by equivalent-sphere diameter."),
  n_domains_untruncated: count("Structures fully inside", "Structures that do not touch the edge of the stack; the size and shape medians use only these."),
  density_large_per_mm3: { label: "Large structures per mm³", format: "number", help: "Large structures counted per cubic millimetre of usable material." },
  usable_volume_mm3: {
    label: "Analysed material volume",
    unit: "mm³",
    format: "number",
    help: "Volume of material with enough signal to analyse; counts and densities are per this volume.",
  },
  depleted_fraction: share("Share of material darker than around it", "Volume darker than the surrounding material (the signal kept out), as a share of the analysed material volume."),
  volume_weighted_eq_diameter_um: {
    label: "Volume-weighted diameter",
    unit: "µm",
    format: "number",
    help: "Equivalent-sphere diameter averaged with each structure weighted by its volume, so large structures count more.",
  },
  median_elongation: { label: "Elongation", format: "number", digits: 2, help: "Median ratio of each structure's longest to shortest axis: 1 is round, higher is stretched." },
  median_depth_um: { label: "Typical depth", unit: "µm", format: "number", help: "Median depth of the structures' centres below the sample surface." },
  volume_weighted_enrichment: {
    label: "Brightness inside vs outside, volume-weighted",
    format: "fold",
    help: "Each structure's mean intensity divided by the material just around it, averaged with large structures counting more.",
  },
  mean_intensity_domain: { label: "Intensity inside structures", format: "number", help: "Mean intensity (less the blank, when there is one) of every voxel inside a structure." },
  mean_intensity_matrix: { label: "Intensity of surrounding material", format: "number", help: "Mean intensity (less the blank, when there is one) of the material outside the structures." },
  clark_evans_R: {
    label: "Spacing pattern (Clark–Evans R)",
    format: "number",
    digits: 2,
    help: "Below 1 the structures cluster together, about 1 is random, above 1 they are evenly spaced.",
  },
  // one row per structure (domains_per_domain.csv), and inside vs surrounding material with depth (domains_depth_partition.csv)
  eq_diameter_um: { label: "Diameter", unit: "µm", format: "number", help: "Equivalent-sphere diameter: the diameter of a sphere with the structure's volume." },
  volume_um3: num("Volume", "Volume of the structure.", "µm³"),
  sphericity: ratio("Roundness", "Sphericity: 1 is a perfect sphere, lower is flattened or irregular."),
  z_um: num("Height in the stack", "Position of the centre along the stack (z), from the first slice.", "µm"),
  y_um: num("Position down the image", "Position of the centre down the image (y).", "µm"),
  x_um: num("Position across the image", "Position of the centre across the image (x).", "µm"),
  "domains:depth_um": num("Depth", "Depth of the centre below the sample surface.", "µm"),
  mean_inside: num("Intensity inside", "Mean intensity (less the blank, when there is one) inside the structure."),
  mean_shell: num("Intensity just around it", "Mean intensity (less the blank, when there is one) of the material in a thin shell round the structure."),
  enrichment: { label: "Brightness inside vs around", format: "fold", help: "The structure's mean intensity divided by that of the material just around it." },
  mean_domain: { label: "Inside structures", format: "number", help: "Mean intensity (less the blank, when there is one) inside structures at this depth." },
  mean_matrix: { label: "Surrounding material", format: "number", help: "Mean intensity (less the blank, when there is one) of the material outside structures at this depth." },
  mean_depleted: { label: "Darker than around it", format: "number", help: "Mean intensity (less the blank, when there is one) of material darker than its surroundings at this depth." },
  // the domains analysis's own word: another table's density_per_mm3 is not of structures
  "domains:density_per_mm3": { label: "Structures per mm³", format: "number", help: "Structures counted per cubic millimetre of usable material." },
  "domains:volume_fraction": { label: "Share of material volume", format: "percent", help: "Volume inside structures, as a share of the analysed material volume." },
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
    help: "Median of each structure's mean intensity divided by the material just around it.",
  },
  domain_matrix_ratio: {
    label: "Brightness inside vs outside, all structures pooled",
    format: "fold",
    help: "Mean intensity of all structures together divided by the mean of all surrounding material (blank subtracted), not structure by structure.",
  },
  usable_depth_um: { label: "Usable depth", unit: "µm", format: "number", help: "Deepest slice with enough signal to analyse." },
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
  retention: {
    label: "Signal left",
    windowJoin: " at ",
    format: "percent",
    help: "The surface-normalised signal at this depth below the surface: the share of the surface signal left there. Missing past the stack's depth.",
    perWindow: true,
  },
  lambda_um: {
    label: "Penetration constant λ",
    unit: "µm",
    format: "number",
    help: "Depth at which the signal falls to 1/e (37 %) of its surface value, from an exponential fit. Where it is longer than the stack is deep it is right-censored (shown as > the stack's depth); missing where the fit was rejected.",
    validWhen: "lambda_fit_ok",
    missingWhy: "no accepted fit",
    censored: { above: "lambda_censored", bound: "lambda_bound_um" },
  },
  lambda_censored: record("λ beyond the depths sampled", "“above” when the fitted λ is longer than the stack is deep (right-censored: the true λ is longer still), “below” when shorter than a z-step."),
  lambda_bound_um: record("λ censoring bound", "The depth λ is censored at: the stack's depth (above) or its z-step (below).", "µm"),
  auc_absolute: {
    label: "Absolute AUC",
    unit: "a.u. × µm",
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
  surface_offset_um: { label: "Surface offset", unit: "µm", format: "number", help: "How far below the first slice the detected sample surface lies, on average." },
  surface_censored_fraction: share("Surface not found", "Share of the field where no sample surface was detected; those pixels are left out of the profile."),
  voxel_z_um: record("Slice spacing", "Distance between z slices.", "µm"),
  n_slices: record("Slices", "Number of z slices in the stack."),
  // a note in words (empty when the channels were named), never a measure, even when no stack needed one
  channel_note: record("Channel note", "Why a stack's live and dead channels were taken by position, when they were."),
  // Live/Dead viability
  viability_area: {
    label: "Viability (by area)",
    format: "percent",
    help: "Live area as a share of live plus dead area, segmented on the maximum projection itself (thresholds found in 2D).",
  },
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
  live_frac_midplane: share("Live fraction, middle slice", "Share of the stack's middle slice segmented as live (in 3D): the 2D shortcut of imaging one plane."),
  viability_3d: share("Viability (3D, voxelwise)", "Live voxels as a share of live plus dead voxels, in the whole volume."),
  viability_mip: share(
    "Viability, 3D masks projected",
    "Live as a share of live plus dead pixels once the stack's 3D masks are projected flat: the 2D shortcut compared with 3D. Not Viability (by area), which segments the projected image itself, so the two can differ by many points.",
  ),
  viability_midplane: share("Viability, middle slice", "Live as a share of live plus dead pixels in the stack's middle slice: the 2D shortcut of imaging one plane."),
  viability_brightest: share("Viability, brightest slice", "Live as a share of live plus dead pixels in the stack's brightest slice: the 2D shortcut of imaging the plane in focus."),
  viability_mean_slices: share("Viability, mean of slices", "The mean of every slice's own viability (slices with a live or dead pixel)."),
  live_frac_brightest: share("Live fraction, brightest slice", "Share of the stack's brightest slice segmented as live (in 3D): the 2D shortcut of imaging the plane in focus."),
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
  // one row per stack and slice (viability_depth_per_stack.csv), and their condition means (viability_depth_group.csv)
  live_by_z: share("Live coverage", "Share of the slice's area covered by live signal."),
  dead_by_z: share("Dead coverage", "Share of the slice's area covered by dead signal."),
  viability_by_z: share("Viability", "Live area as a share of live plus dead area in the slice; blank where a slice has neither."),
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
    label: "Coverage unevenness (CV)",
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
  ...QUANT_OPTIONAL,
  median_cluster_area_um2: { label: "Median cluster area", unit: "µm²", format: "number", help: "Middle value of the cluster areas." },
  mean_cluster_area_px: { label: "Mean cluster area", unit: "px", format: "number", help: "Average area of one cluster, in pixels." },
  median_cluster_area_px: { label: "Median cluster area", unit: "px", format: "number", help: "Middle value of the cluster areas, in pixels." },
  replicate: record("Replicate", "The file's number within its condition."),
};

/** Units a column name ends a word with, as written. */
const UNITS: Record<string, string> = { um: "µm", um2: "µm²", um3: "µm³", mm2: "mm²", mm3: "mm³", px: "px", pct: "%" };
/** Words a column name abbreviates or should not lower-case: dyes, acronyms, short forms. */
const WORDS: Record<string, string> = {
  nn: "NN",
  gfp: "GFP",
  rfp: "RFP",
  yfp: "YFP",
  cfp: "CFP",
  dapi: "DAPI",
  fitc: "FITC",
  pi: "PI",
  dna: "DNA",
  cv: "CV",
  auc: "AUC",
  mip: "MIP",
  roi: "ROI",
  id: "ID",
  "2d": "2D",
  "3d": "3D",
  dist: "distance",
  vol: "volume",
};

/**
 * The words of a column the dictionary does not know: "mean_cluster_area_px" → "Mean cluster
 * area (px)", "nucleus_vol_um3_median" → "Nucleus volume median (µm³)", "nn_dist" → "NN
 * distance", "density_per_mm3" → "Density per mm³" (a unit after "per" stays in place).
 */
export function humanise(key: string): string {
  const parts = key.split("_").filter(Boolean);
  const at = parts.findIndex((w, i) => UNITS[w.toLowerCase()] !== undefined && parts[i - 1]?.toLowerCase() !== "per");
  const unit = at < 0 ? undefined : UNITS[parts[at]!.toLowerCase()];
  const words = parts
    .filter((_, i) => i !== at)
    .map((w) => WORDS[w.toLowerCase()] ?? UNITS[w.toLowerCase()] ?? w)
    .join(" ");
  const text = words.charAt(0).toUpperCase() + words.slice(1);
  return unit ? (text ? `${text} (${unit})` : unit) : text;
}

/** The per-window metric a column such as "auc_absolute_0_100um" belongs to, if any. */
const windowBase = (column: string) => Object.keys(METRICS).find((k) => METRICS[k]!.perWindow && column.startsWith(`${k}_`));

/** A per-window or per-depth measure's label with its window: "Normalised AUC, 0–100 µm", "Signal left at 240 µm". */
export const windowedLabel = (info: Pick<MetricInfo, "label" | "windowJoin">, window: string): string => shownUnits(`${info.label}${info.windowJoin ?? ", "}${windowTitle(window)}`);

/** A column in words: the analysis's own meaning first, then the shared one, then a per-window metric with its window ("Normalised AUC, full depth"), else humanised. */
export function metricInfo(column: string, analysis?: AnalysisId | null): MetricInfo {
  return inPixels ? pixelUnits(metricInfoAsMeasured(column, analysis)) : metricInfoAsMeasured(column, analysis);
}

function metricInfoAsMeasured(column: string, analysis?: AnalysisId | null): MetricInfo {
  const known = (analysis && METRICS[`${analysis}:${column}`]) || METRICS[column];
  if (known) return known;
  const base = windowBase(column);
  if (base) return { ...METRICS[base]!, label: windowedLabel(METRICS[base]!, column.slice(base.length + 1)) };
  const shell = shellNumber(column);
  return shell !== null ? shellInfo(shell) : { label: humanise(column), format: "number", help: "" };
}

/** Whether the run shown measured files that record no pixel size (1 µm per pixel assumed): its lengths, areas and
    densities are then in pixels, and every unit says so (`setPixelUnits`, set by the run's view while it shows). */
let inPixels = false;

/** Show every unit in pixels (a run of uncalibrated files) or as measured, until set again. */
export function setPixelUnits(on: boolean): void {
  inPixels = on;
}

// A unit as measured, in the pixels a run of uncalibrated files measured it in (1 µm per pixel was assumed).
const PIXEL_UNITS: [RegExp, string][] = [
  [/µm³|µm\^3/g, "voxels"],
  [/µm²/g, "px²"],
  [/µm/g, "px"],
  [/mm³/g, "10⁹ voxels"],
  [/mm²/g, "10⁶ px²"],
];
export const inPixelWords = (text: string) => PIXEL_UNITS.reduce((t, [unit, px]) => t.replace(unit, px), text);

/** Words that name a unit ("Depth (µm)"), in pixels while a run of uncalibrated files shows (`setPixelUnits`). */
export const shownUnits = (text: string) => (inPixels ? inPixelWords(text) : text);

/** A measure's words with its units in pixels. */
function pixelUnits(info: MetricInfo): MetricInfo {
  return { ...info, label: inPixelWords(info.label), ...(info.unit ? { unit: inPixelWords(info.unit) } : {}) };
}

/** Whether the dictionary names `column` as a measure (or a measure's window), not a record of how it was made. */
export const isKnownMeasure = (column: string): boolean => {
  const info = METRICS[column] ?? (windowBase(column) ? METRICS[windowBase(column)!] : undefined);
  return !!info && !info.bookkeeping;
};

/** A per-sample column's metric; a per-window column ("auc_absolute_0_100um") is read as its metric and window label. */
export function columnMetric(column: string, analysis?: AnalysisId | null): { info: MetricInfo; window: string | null } {
  if ((analysis && METRICS[`${analysis}:${column}`]) || METRICS[column]) return { info: metricInfo(column, analysis), window: null };
  const base = windowBase(column);
  return base ? { info: METRICS[base]!, window: column.slice(base.length + 1) } : { info: metricInfo(column, analysis), window: null };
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
const WINDOWED = /^(.+?)(, | at )(\d[\d.]*–\d[\d.]* (?:µm|px)|\d[\d.]* (?:µm|px)|full depth)$/;

/** A depth window's label split into its measure and the window with its joint; null for any other label. */
export const windowedParts = (label: string): { head: string; tail: string } | null => {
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

/** A label inside a sentence: "Penetration constant λ" → "penetration constant λ"; acronyms stay ("AUC"). */
export function inProse(label: string): string {
  const second = label.charAt(1);
  // a measure named after a person keeps the name's capital mid-sentence ("Euler number", "Clark–Evans R")
  if (EPONYM.test(label)) return label;
  return second && second === second.toUpperCase() && second !== second.toLowerCase() ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

const EPONYM = /^(Euler|Clark|Gini|Ripley|Morisita|Pearson|Spearman|Cliff|Mann|Feret|Shannon|Jonckheere|Welch|Hill|Otsu|Li|Gaussian|Fiji|Moran|Hessian|Sholl)\b/;
