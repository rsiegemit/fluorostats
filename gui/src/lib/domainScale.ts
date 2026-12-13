// "Bright regions in a material" sizes in the GUI, fitted to the stacks at hand. The analysis's defaults are lengths in µm
// (smallest structure, surroundings, smoothing, splitting, large size) and a 2× pooling, right for one scale of image
// only: on a 12.8 µm field a 20 µm smallest structure finds nothing, on a 6 mm field it is one pixel. When the defaults
// do not fit the stacks' pixels and field, every default length is scaled by one factor, so the smallest structure is
// a few pixels across and well inside the field, and the pooling is dropped for fields that need every pixel. Lengths
// the user set are kept as set. The command line's defaults are not changed.

import type { Param, StackMeta } from "@/api/types";
import type { SettingValues } from "@/components";
import { fmtNumber } from "./format";

/** The lengths scaled together, in µm (smoothing is three: depth, height, width). */
const LENGTHS = ["min_diameter_um", "background_sigma_um", "split_min_distance_um", "large_diameter_um", "smooth_sigma_um"] as const;
const POOL = "downsample_xy";
/** A scaled smallest structure is this many pixels across: small enough for small things, large enough to be a shape. */
const SCALED_PX = 8;
/** The defaults are kept while the smallest structure spans at least this many (pooled) pixels… */
const FEWEST_PX = 3;
/** …is at most this share of the field, and the surroundings at most this share. */
const STRUCTURE_SHARE = 1 / 8;
const SURROUNDINGS_SHARE = 1 / 4;
/** Pooling is kept only on fields at least this many pixels across; a smaller field needs every pixel. */
const POOL_FROM_PX = 1024;

/** What the sizes are fitted to: the narrowest field, its pixels across, and the coarsest pixel. */
interface FieldGeometry {
  fieldUm: number;
  fieldPx: number;
  pixelUm: number;
}

/** A stack's field and pixel, in µm (null for a stack with no pixels). */
export function fieldOf(meta: Pick<StackMeta, "shape" | "voxel_size_um">): FieldGeometry | null {
  const [, , y, x] = meta.shape;
  const [, vy, vx] = meta.voxel_size_um;
  if (!(y > 0 && x > 0 && vy > 0 && vx > 0)) return null;
  return { fieldUm: Math.min(y * vy, x * vx), fieldPx: Math.min(y, x), pixelUm: Math.max(vy, vx) };
}

/** Several stacks' geometry: the narrowest field and the coarsest pixel, so the sizes fit every stack (null for none). */
export function narrowest(fields: readonly (FieldGeometry | null)[]): FieldGeometry | null {
  const known = fields.filter((f): f is FieldGeometry => f !== null);
  if (!known.length) return null;
  return { fieldUm: Math.min(...known.map((f) => f.fieldUm)), fieldPx: Math.min(...known.map((f) => f.fieldPx)), pixelUm: Math.max(...known.map((f) => f.pixelUm)) };
}

/** A length to two significant figures (0.16, 4, 30, 400): the scaled defaults read as values someone would type. */
const tidy = (um: number) => Number(um.toPrecision(2));

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Whether the smallest structure `d` fits `g` at this pooling: a few pixels across and well inside the field. */
const structureFits = (d: number, pool: number, g: FieldGeometry) => d / (g.pixelUm * pool) >= FEWEST_PX && d <= g.fieldUm * STRUCTURE_SHARE;

/** `values` with the surroundings at most a quarter of the field (as they are when they already are, or have none). */
function withSurroundings(values: SettingValues, g: FieldGeometry): SettingValues {
  const bg = num(values.background_sigma_um);
  const most = g.fieldUm * SURROUNDINGS_SHARE;
  return bg === null || bg <= most ? values : { ...values, background_sigma_um: tidy(most) };
}

/**
 * `values` with the structure sizes fitted to `g` when they do not fit it. A smallest structure that fits keeps every
 * length, the surroundings at most a quarter of the field. One that does not has every length scaled by the factor that
 * makes it `SCALED_PX` pixels across (at most an eighth of the field, at least `FEWEST_PX` pixels), and no pooling on a
 * field under `POOL_FROM_PX` pixels. As they are when the geometry is unknown, the settings have no smallest structure,
 * or the user set any length or the pooling (`set`).
 */
export function withFieldScale(values: SettingValues, g: FieldGeometry | null, set?: SettingValues): SettingValues {
  const d = num(values.min_diameter_um);
  if (g === null || d === null || d <= 0 || [...LENGTHS, POOL].some((k) => set?.[k] !== undefined)) return values;
  if (structureFits(d, num(values[POOL]) ?? 1, g)) return withSurroundings(values, g);
  const target = Math.max(FEWEST_PX * g.pixelUm, Math.min(SCALED_PX * g.pixelUm, g.fieldUm * STRUCTURE_SHARE));
  const k = tidy(target) / d;
  const out: SettingValues = { ...values };
  for (const key of LENGTHS) {
    const v = values[key];
    if (Array.isArray(v)) out[key] = v.map((x) => (typeof x === "number" ? tidy(x * k) : x));
    else if (num(v) !== null) out[key] = tidy((v as number) * k);
  }
  if (num(values[POOL]) !== null && g.fieldPx < POOL_FROM_PX) out[POOL] = 1;
  return withSurroundings(out, g);
}

/** "Smallest structure (20 µm) is wider than the field (12.8 µm across), so no structure can be found.", or null. */
export function wideStructureNote(values: SettingValues, g: FieldGeometry | null, label: string): string | null {
  const d = num(values.min_diameter_um);
  if (g === null || d === null || d < g.fieldUm) return null;
  return `${label} (${fmtNumber(d)} µm) is wider than the field (${fmtNumber(g.fieldUm)} µm across), so no structure can be found. Set it to the size of what you look for.`;
}

/**
 * What Explore says of the sizes of one stack (`g`) with these settings (`values`): that its defaults (`raw`, the
 * analysis's) were fitted while the smallest structure is still the fitted one, and that the smallest structure is wider
 * than the field. None for an analysis without a smallest structure.
 */
export function sizeNotes(params: readonly Param[], raw: SettingValues, values: SettingValues, g: FieldGeometry | null): string[] {
  const label = params.find((p) => p.name === "min_diameter_um")?.label;
  if (!label) return [];
  const fitted = withFieldScale(raw, g);
  const scaled = values.min_diameter_um === fitted.min_diameter_um ? scaledNote(raw, fitted, g, label) : null;
  return [scaled, wideStructureNote(values, g, label)].filter((n): n is string => n !== null);
}

/** "Sizes are fitted to the pixels (0.5 µm) and field (64 µm across): Smallest structure 4 µm. …" when `withFieldScale` changed them, else null. */
export function scaledNote(before: SettingValues, after: SettingValues, g: FieldGeometry | null, label: string): string | null {
  if (g === null || before === after) return null;
  return `${label} is set to ${fmtNumber(num(after.min_diameter_um))} µm to fit the pixel size (${fmtNumber(g.pixelUm)} µm) and the ${fmtNumber(g.fieldUm)} µm field. Set it to the size of the structures you are looking for.`;
}
