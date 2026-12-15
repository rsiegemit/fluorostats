// Checks across an experiment's stacks from how each was imaged (its thumbnail's
// X-Imaging): a stack no analysis of depth can measure (one 2D image, an all-zero or flat
// stack), stacks imaged at different pixel sizes or with different channels, which
// the run would compare without a word, and a channel that stands near its noise.

import { basename, listed, namesApart, sig3 } from "@/lib/format";
import type { Analysis } from "@/api/types";
import type { Imaging } from "./thumbs";
import { isBlankName } from "@/lib/names";

/** What the checks read of the analysis: its id and the catalog's flags. */
export type CheckedAnalysis = Pick<Analysis, "id"> & Partial<Pick<Analysis, "planes" | "fits_windows" | "surface_check" | "input">>;

/** Whether a reason is `zStackFor2d`'s: a z-stack under an analysis of single 2D images. */
export const isZStackFor2d = (why: string) => /^it is a z-stack of \d+ planes, and this analysis measures single 2D images/.test(why);

/** Why a z-stack cannot be measured by an analysis of single 2D images, and the two ways on. */
export const zStackFor2d = (planes: number) =>
  `it is a z-stack of ${planes} planes, and this analysis measures single 2D images: choose an analysis of z-stacks, or save one plane or a projection of it first`;

/** Why a single 2D image cannot be measured by an analysis of z-stacks. */
export const FLAT_FOR_3D ="it is a single 2D image, and this analysis measures z-stacks";

/** Whether a reason is only the file's shape: a 2D image under an analysis of z-stacks, or the other way round. */
export const isPlanesReason = (why: string) => why === FLAT_FOR_3D || isZStackFor2d(why);

/** The analysis that measures files of the other shape than `analysis` does (single 2D images for z-stacks, and back),
    from the same input; the general one first. */
export function otherPlanesAnalysis<A extends Pick<Analysis, "planes" | "input" | "general">>(analyses: readonly A[], analysis: A | undefined): A | undefined {
  const other = analysis?.planes === "3d" ? "2d" : analysis?.planes === "2d" ? "3d" : null;
  const fits = analyses.filter((a) => other && a.planes === other && a.input === analysis?.input);
  return fits.find((a) => a.general) ?? fits[0];
}

/**
 * Why each stack cannot be measured by `analysis`, by path: a single 2D image for an analysis of
 * z-stacks (`planes` "3d"), a z-stack for an analysis of single 2D images ("2d"; no `planes`: either
 * shape), or a measured channel that holds one value everywhere (nothing to segment or normalise).
 * While what a file's unnamed planes are is still asked (`planesSaid` false), its shape is no reason: the answer
 * decides it, never a note stating it as fact beside the question (r15 walk N15).
 */
export function unmeasurable(imaging: ReadonlyMap<string, Imaging>, analysis: CheckedAnalysis | null | undefined, planesSaid = true): Map<string, string> {
  const out = new Map<string, string>();
  for (const [path, im] of imaging) {
    const asked = !planesSaid && (im.unlabelled_planes ?? 0) > 0 && !im.planes;
    if (asked && im.constant === null) continue;
    if (asked) out.set(path, `every voxel holds ${im.constant}, so there is no signal to measure`);
    else if (analysis?.planes === "3d" && im.shape[1] === 1) out.set(path, FLAT_FOR_3D);
    else if (analysis?.planes === "2d" && im.shape[1] > 1) out.set(path, zStackFor2d(im.shape[1]));
    // a file named like a blank may well be flat (no dye): Run asks whether it is a blank, never this
    else if (im.constant !== null && !isBlankName(path)) out.set(path, `every voxel holds ${im.constant}, so there is no signal to measure`);
  }
  return out;
}

/** A pixel size as people read it: three significant figures ("0.828", "3.98"). */
const um = (v: number) => String(sig3(v));

/** "3.98 µm (1 stack: a.oib)", or "0.828 µm (6 stacks)". */
const sizeGroup = (size: string, names: readonly string[]) => `${size} µm (${names.length === 1 ? `1 stack: ${names[0]}` : `${names.length} stacks`})`;

/** What differing pixel sizes and z-steps mean for `analysis`: an analysis of depth reads along z only. */
function consequences(analysis: CheckedAnalysis | null | undefined): { pixel: string; step: string } {
  if (analysis?.fits_windows)
    return {
      pixel: "The AUC and λ are measured along z and do not depend on it.",
      step: "Depth is read in µm, so the profiles compare; the larger steps resolve depth more coarsely.",
    };
  return {
    pixel: "Fractions compare across them; lengths, counts and areas per field depend on the field imaged.",
    step: "Fractions compare across them; structures along z are resolved more coarsely at the larger steps.",
  };
}

/** The sizes of calibrated stacks on one axis (`axis` of `voxel_um`), each with its stacks' names, smallest first. */
function sizesOn(imaging: ReadonlyMap<string, Imaging>, axis: 0 | 2): [string, string[]][] {
  const by = new Map<string, string[]>();
  for (const [path, im] of imaging) if (im.calibrated) by.set(um(im.voxel_um[axis]), [...(by.get(um(im.voxel_um[axis])) ?? []), basename(path)]);
  return [...by].sort((a, b) => Number(a[0]) - Number(b[0]));
}

/**
 * What the run would compare without a word, a sentence each: calibrated stacks imaged at more than one
 * pixel size or z-step (what that means for `analysis`), and stacks whose channels differ (the channel setting may pick
 * another dye in some), each set with the conditions holding it (`conditionOf`, by path). While fewer than `total`
 * stacks have been read, each sentence says how many it is of (never a partial count stated as the whole).
 */
export function imagingNotes(imaging: ReadonlyMap<string, Imaging>, total = imaging.size, analysis?: CheckedAnalysis | null, conditionOf: ReadonlyMap<string, string> = new Map()): string[] {
  const notes = imagingSentences(imaging, analysis, conditionOf);
  return imaging.size < total ? notes.map((n) => `${n.slice(0, -1)} (${imaging.size} of ${total} stacks checked so far).`) : notes;
}

/** Signal-to-noise (`Imaging.snr`) below which a channel is said to stand near the noise: noise alone reads about 3. */
const NEAR_NOISE = 4;

/** "PI stands near the noise in 2 stacks (a.oib and b.oib: signal-to-noise 2.9 to 3.2, …)": one sentence per channel
    (by name, else by position) that some stacks hold at or barely above their noise. A file named like a blank is
    never said to: a blank holds no stain, so its channels stand at the noise by design. */
function noiseSentences(imaging: ReadonlyMap<string, Imaging>): string[] {
  const low = new Map<string, { paths: string[]; snrs: number[] }>();
  for (const [path, im] of imaging)
    (isBlankName(path) ? [] : (im.snr ?? [])).forEach((v, i) => {
      if (v === null || v >= NEAR_NOISE) return;
      const name = im.channels[i] || `Channel ${i + 1}`;
      const at = low.get(name) ?? { paths: [], snrs: [] };
      low.set(name, { paths: [...at.paths, path], snrs: [...at.snrs, v] });
    });
  return [...low].map(([name, { paths, snrs }]) => {
    const names = namesApart(paths); // two folders' p.bmp: A/p.bmp and B/p.bmp
    const lo = Math.min(...snrs).toFixed(1);
    const hi = Math.max(...snrs).toFixed(1);
    const range = lo === hi ? lo : `${lo} to ${hi}`;
    // 0.0: the brightest voxels are no brighter than the typical one, an even fill rather than a broken reading
    const even = lo === "0.0" ? ", 0.0 meaning its brightest voxels are no brighter than its typical one" : "";
    const where = names.length === 1 ? `in ${names[0]} (signal-to-noise ${range}` : `in ${names.length} stacks (${listed(names)}: signal-to-noise ${range}`;
    return `${name} stands near the noise ${where}, where noise alone reads about 3${even}). A measure that outlines structures in that channel there may count noise; check ${names.length === 1 ? "that stack" : "those stacks"} in Explore.`;
  });
}

function imagingSentences(imaging: ReadonlyMap<string, Imaging>, analysis: CheckedAnalysis | null | undefined, conditionOf: ReadonlyMap<string, string>): string[] {
  const notes: string[] = [];
  const said = consequences(analysis);
  const sizes = sizesOn(imaging, 2);
  if (sizes.length > 1) notes.push(`The stacks were imaged at ${sizes.length} pixel sizes: ${listed(sizes.map(([s, n]) => sizeGroup(s, n)))}. ${said.pixel}`);
  // a single plane has no step to speak of
  const zSteps = sizesOn(new Map([...imaging].filter(([, im]) => im.shape[1] > 1)), 0);
  if (zSteps.length > 1) notes.push(`The stacks were imaged at ${zSteps.length} z-steps: ${listed(zSteps.map(([s, n]) => sizeGroup(s, n)))}. ${said.step}`);
  const bySet = new Map<string, string[]>();
  // by their names; a stack whose file names no channel by how many it has, so a missing name is never taken for a match
  const setOf = (im: Imaging) => (im.channels.some(Boolean) ? im.channels.join(" / ") : `${im.shape[0]} unnamed ${im.shape[0] === 1 ? "channel" : "channels"}`);
  const where = new Map<string, Set<string>>();
  for (const [path, im] of imaging) {
    bySet.set(setOf(im), [...(bySet.get(setOf(im)) ?? []), basename(path)]);
    const c = conditionOf.get(path);
    if (c) where.set(setOf(im), (where.get(setOf(im)) ?? new Set()).add(c));
  }
  if (bySet.size > 1) {
    const sets = [...bySet].sort((a, b) => b[1].length - a[1].length);
    // each set with the conditions that hold it, so a stain that differs by condition reads as such
    const of = (set: string) => (where.get(set)?.size ? ` (${listed([...where.get(set)!])})` : "");
    notes.push(`The stacks carry different channels: ${listed(sets.map(([set, n]) => `${set} in ${n.length === 1 ? n[0] : `${n.length} stacks`}${of(set)}`))}. Check that the measured channel is the same dye in every one.`);
  }
  // a profile over depth averages each slice and outlines nothing, so it never counts noise as structure
  return analysis?.fits_windows ? notes : [...notes, ...noiseSentences(imaging)];
}
