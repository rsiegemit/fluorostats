// A folder run's dense-nuclei segmentation steps and object count, in Methods' words
// (kept apart from methods.ts, which holds the sentences of every analysis).

import { appliedSizeLimit } from "./dataNotes";
import { asFinite } from "./format";
import { str, type Obj } from "./record";
import { countsObjects } from "./recordCompute";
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
  return block > 0 ? `, a ${element} counting as signal only if it was also above the Gaussian-weighted local mean over a block about ${pyG(block)} µm across (scikit-image threshold_local)` : "";
}

/** The noise guard a run had on (--noise-guard), or "": what it checks; a file it acted on says so in its own note. */
export function noiseGuardStep(m: Obj): string {
  return m.noise_guard === true ? ", guarded against a threshold in the noise (one within half a pixel-noise level of the median that cut the field into more pieces than objects of the size limit could fill, or within one level into more than twice as many, was raised in half noise levels until they could all be objects)" : "";
}

/** A white top-hat of `um` µm (--bg-radius-um, a Live/Dead run's `seg.bg_radius_um`), in words. */
export const topHat = (um: number) => `white top-hat, radius ${pyG(um)} µm in-plane`;

/** The background correction a run applied after smoothing (the catalog's "Uneven background correction"): one white
    top-hat (`preprocess.background_subtract`) given in µm (--bg-radius-um) or as a disk radius in pixels (--bg-radius);
    "" for none. */
export function backgroundPhrase(m: Obj): string {
  const um = asFinite(m.bg_radius_um) ?? 0;
  if (um > 0) return `background-corrected (${topHat(um)})`;
  const px = asFinite(m.bg_radius) ?? 0;
  return px > 0 ? `background-corrected (white top-hat, disk radius ${px} px)` : "";
}

/** The size limit a run applied: --min-size-um3 (µm³) or --min-size-um2 (µm²) when set, else --min-size in voxels (pixels); "" when unrecorded.
    A limit in µm that every file applied along an axis with no size is said in the voxels it came to (`appliedSizeLimit`): never
    as µm³, nor as voxels of its µm³ value, which a stack with only its z-step known did not apply (r40 NL-A). */
export function sizeLimitStep(m: Obj, is3d: boolean): string {
  const applied = appliedSizeLimit(m);
  if (applied) return `; objects smaller than ${applied} were removed`;
  const um3 = asFinite(m.min_size_um3) ?? 0;
  if (um3 > 0) return `; objects smaller than ${pyG(um3)} µm³ were removed`;
  const um2 = asFinite(m.min_size_um2) ?? 0;
  if (um2 > 0) return `; objects smaller than ${pyG(um2)} µm² were removed`;
  const size = asFinite(m.min_size);
  return size !== null ? `; objects smaller than ${size} ${is3d ? "voxels" : "pixels"} were removed` : "";
}

/** How touching objects were split: from intensity seeds (--split-seeds log / hmax), else by distance, else "". */
function splitPhrase(m: Obj, split: number): string {
  const seeds = str(m.split_seeds) ?? "distance";
  if (seeds === "log") return `, touching objects first split by a watershed seeded at the peaks of the scale-normalised Laplacian of Gaussian of the signal (σ = ${pyG(asFinite(m.seed_sigma_um) ?? 0)} µm)`;
  if (seeds === "hmax") return `, touching objects first split by a watershed seeded at the h-maxima of the signal (h = ${pyG(asFinite(m.seed_h) ?? 0)} of its 1st–99th percentile range inside the mask)`;
  return split > 0 ? `, touching objects first split by a distance-transform watershed (split distance ${pyG(split)} µm)` : "";
}

/** How the objects were then redrawn (--split-flood intensity, --object-opening plane, --z-trim), each step said only when on, or "".
    The core size and the margin are read only by the flood, so they are said only with it. */
function refinePhrase(m: Obj, is3d: boolean, split: boolean): string {
  const element = is3d ? "voxels" : "pixels";
  const extent = asFinite(m.extent_local_otsu_um) ?? 0;
  const grown = extent > 0 ? `, over the mask grown, for each object, by the ${element} above the Otsu threshold of its bounding box widened by ${pyG(extent)} µm` : "";
  const flood = str(m.split_flood) === "intensity" ? `${split ? ", then" : ","} each redrawn by a watershed of the negative of the signal from its core (its ${element} at least ${pyG(asFinite(m.split_core_fraction) ?? 0)} of its greatest depth from its edge)${grown}` : "";
  const trim = asFinite(m.z_trim) ?? 0;
  // said of each object, in the order they ran, and without an "and" of their own: the sentence's "and reported as count" has the objects for its subject
  const steps = [str(m.object_opening) === "plane" ? "opened in-plane with a 4-neighbour cross" : "", trim > 0 ? `cleared of its z-slices of area under ${pyG(trim)} of its largest slice's` : ""].filter(Boolean);
  return `${flood}${steps.length ? `, each ${steps.join(", then ")}` : ""}`;
}

/** The object count of a folder run (Count objects, or a measure that counts them; a split implies it), or "". */
export function objectSentence(m: Obj, is3d: boolean): string {
  if (!countsObjects(m)) return "";
  const split = asFinite(m.split_min_distance_um) ?? 0;
  const first = splitPhrase(m, split);
  const edge = m.exclude_border_objects === true ? "; objects touching the image edge were left out" : "";
  const per = is3d ? "mm³ and median equivalent-sphere diameter" : "mm² and median equivalent-circle diameter";
  return `Objects were counted as connected regions of the segmented signal${first}${refinePhrase(m, is3d, first !== "")}${edge} and reported as count, density per ${per}.`;
}

/** Live/Dead's size limit given in µm: a disk of that diameter at each stack's pixel size, or, when no stack has one, the
    default pixels it was replaced by (`defaultPx`; r41 HV-C: "converted to pixels at each stack's pixel size" read oddly). */
export const diameterStep = (diameter: number, defaultPx: number | null, noun: string) =>
  defaultPx !== null ? `, removing objects below ${defaultPx} pixels (the default for ${noun}s with no pixel size)` : `, removing objects smaller than a disk ${diameter} µm across (converted to pixels at each ${noun}'s pixel size)`;
/** --spheroid-geometry in Methods' words: the outline, the shells and bands, and what a density is (`spheroid.py`). */
export const SPHEROID_WORDS =
  "the spheroid's outline (the segmented signal closed by a ball whose radius was the larger of the objects' median diameter and their median nearest-neighbour spacing, its holes filled, the largest piece kept), its volume and equivalent diameter, and the object density (objects whose centre lay within, per volume) in five shells of equal width in distance from the outline, scaled to the spheroid's deepest point (core to rim), and in five bands of equal depth below its top surface (a documented choice, not benchmarked)";
