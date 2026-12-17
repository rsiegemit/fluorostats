// A folder run's dense-nuclei segmentation steps and object count, in Methods' words
// (kept apart from methods.ts, which holds the sentences of every analysis).

import { asFinite } from "./format";
import { str, type Obj } from "./record";
import { pyG } from "./windows";

/** The reference slice of each depth-attenuation correction (`preprocess.attenuation_correct`), in prose. */
const ATTENUATION_REFERENCE: Record<string, string> = {
  max: "that of the brightest slice",
  first: "that of the first slice",
  mean: "the mean over all slices",
};

/** The depth-attenuation correction a run applied before smoothing (--attenuation-correction), or "": "none"
    (quant3d's default) and absent (quant2d, older runs) are both no correction. */
export function depthCorrectionStep(m: Obj): string {
  const reference = str(m.attenuation_correction);
  if (!reference || reference === "none") return "";
  return ` corrected for signal lost with depth (every z-slice scaled so that its mean intensity matched ${ATTENUATION_REFERENCE[reference] ?? reference})`;
}

/** The local threshold a run (or a Live/Dead run's `seg`) added to its global one (--local-block-um), or "". */
export function localThresholdStep(blockUm: unknown, element: "voxel" | "pixel"): string {
  const block = asFinite(blockUm) ?? 0;
  return block > 0 ? `, a ${element} counting as signal only if it was also above the local mean over a block about ${pyG(block)} µm across (scikit-image threshold_local)` : "";
}

/** The measures that count objects although Count objects is off (each says "Counts objects" in its help). */
const COUNTING = (m: Obj) =>
  m.object_spacing === true || m.point_pattern === true || m.object_homogeneity === true || (str(m.radial_centre) ?? "off") !== "off" || m.associate_channel != null;

/** How touching objects were split: from intensity seeds (--split-seeds log / hmax), else by distance, else "". */
function splitPhrase(m: Obj, split: number): string {
  const seeds = str(m.split_seeds) ?? "distance";
  if (seeds === "log") return `, touching objects first split by a watershed seeded at the peaks of the scale-normalised Laplacian of Gaussian of the signal (σ = ${pyG(asFinite(m.seed_sigma_um) ?? 0)} µm)`;
  if (seeds === "hmax") return `, touching objects first split by a watershed seeded at the h-maxima of the signal (h = ${pyG(asFinite(m.seed_h) ?? 0)} of its 1st–99th percentile range inside the mask)`;
  return split > 0 ? `, touching objects first split by a distance-transform watershed (split distance ${pyG(split)} µm)` : "";
}

/** The object count of a folder run (Count objects, or a measure that counts them; a split implies it), or "". */
export function objectSentence(m: Obj, is3d: boolean): string {
  const split = asFinite(m.split_min_distance_um) ?? 0;
  const seeded = (str(m.split_seeds) ?? "distance") !== "distance";
  if (m.count_objects !== true && split <= 0 && !seeded && !COUNTING(m)) return "";
  const edge = m.exclude_border_objects === true ? "; objects touching the image edge were left out" : "";
  const per = is3d ? "mm³ and median equivalent-sphere diameter" : "mm² and median equivalent-circle diameter";
  return `Objects were counted as connected regions of the segmented signal${splitPhrase(m, split)}${edge} and reported as count, density per ${per}.`;
}
