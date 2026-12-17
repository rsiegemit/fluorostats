// What a form needs to say a size in the other unit: the µm one pixel and one z-step are, when every stack in hand agrees.

import type { Imaging, StackMeta } from "@/api/types";

/** µm per pixel in the plane (`xy`) and per z-step (`z`, null when no z-step is known, as for a single plane). */
export interface Calibration {
  xy: number;
  z: number | null;
}

/** One stack's voxel size (z, y, x in µm) and the axes its file gives no size for. */
interface Sized {
  voxel_um: readonly [number, number, number];
  missing: ReadonlySet<string>;
}

type Given = Readonly<Record<string, unknown>>;

/** Sizes that are the same size to what a header writes. */
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-3 * Math.max(a, b);

const positive = (v: unknown): number | null => (Number(v) > 0 ? Number(v) : null);

/** The size all of `stacks` share on the axes `axes` of their voxel size (each missing none of `names`), else null. */
function shared(stacks: readonly Sized[], axes: readonly number[], names: readonly string[]): number | null {
  if (stacks.length === 0 || stacks.some((s) => names.some((n) => s.missing.has(n)))) return null;
  const sizes = stacks.map((s) => Math.pow(axes.reduce((product, a) => product * s.voxel_um[a]!, 1), 1 / axes.length));
  const first = sizes[0]!;
  return first > 0 && sizes.every((v) => same(v, first)) ? first : null;
}

/** The pixel size and z-step a run takes for `stacks`: the one given for the run (`pixel_size_um`, `z_step_um`, which stand for
    the axes the files lack) or else the one every stack records and none disagrees with; null for the plane where there is none.
    Pixels that are not square count by their geometric mean, as a radius in µm is only approximately a pixel count there. */
export function calibrationOf(stacks: readonly Sized[], given: Given = {}): Calibration | null {
  const xy = positive(given.pixel_size_um) ?? shared(stacks, [1, 2], ["y", "x"]);
  if (xy === null) return null;
  return { xy, z: positive(given.z_step_um) ?? shared(stacks, [0], ["z"]) };
}

/** `calibrationOf` for the stack open in Explore (its header's size). */
export const metaCalibration = (meta: Pick<StackMeta, "voxel_size_um" | "missing_axes"> | undefined, given: Given = {}): Calibration | null =>
  meta ? calibrationOf([{ voxel_um: meta.voxel_size_um, missing: new Set(meta.missing_axes ?? []) }], given) : null;

/** `calibrationOf` for every stack an experiment has read. */
export const imagingCalibration = (imaging: ReadonlyMap<string, Pick<Imaging, "voxel_um" | "missing_axes" | "calibrated">>, given: Given = {}): Calibration | null =>
  calibrationOf(
    [...imaging.values()].map((im) => ({ voxel_um: im.voxel_um, missing: new Set(im.missing_axes ?? (im.calibrated ? [] : ["z", "y", "x"])) })),
    given,
  );
