// "Bright regions in a material" sizes in the GUI: what their fit to the stacks at hand says. The analysis's default
// lengths suit one scale of image only; the engine fits them to the stacks' pixels and field (`fit_defaults`, served as
// `api.fit`, the command line's rule too). Lengths the user set are kept as set.

import type { Param, StackMeta } from "@/api/types";
import type { SettingValues } from "@/components";
import { fmtNumber } from "./format";
import { shownUnits } from "./metrics";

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

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** "Smallest structure (20 µm) is wider than the field (12.8 µm across), so no structure can be found.", or null. */
export function wideStructureNote(values: SettingValues, g: FieldGeometry | null, label: string): string | null {
  const d = num(values.min_diameter_um);
  if (g === null || d === null || d < g.fieldUm) return null;
  return `${label} (${fmtNumber(d)} µm) is wider than the field (${fmtNumber(g.fieldUm)} µm across), so no structure can be found. Set it to the size of what you look for.`;
}

/**
 * What Explore says of the sizes of one stack (`g`) with these settings (`values`): that its defaults (`raw`, the
 * analysis's) were fitted (to `fitted`, the engine's fit) while the smallest structure is still the fitted one, and that
 * the smallest structure is wider than the field. None for an analysis without a smallest structure.
 */
export function sizeNotes(params: readonly Param[], raw: SettingValues, fitted: SettingValues, values: SettingValues, g: FieldGeometry | null): string[] {
  const label = params.find((p) => p.name === "min_diameter_um")?.label;
  if (!label) return [];
  const scaled = values.min_diameter_um === fitted.min_diameter_um ? scaledNote(raw, fitted, g, label) : null;
  return [scaled, wideStructureNote(values, g, label)].filter((n): n is string => n !== null);
}

/** "Smallest structure is set to 4 µm for the 0.5 µm pixels and 64 µm field. …" when the fit changed them, else null. */
export function scaledNote(before: SettingValues, after: SettingValues, g: FieldGeometry | null, label: string): string | null {
  if (g === null || Object.keys(after).every((k) => JSON.stringify(after[k]) === JSON.stringify(before[k]))) return null;
  // in pixels the pixel is the unit: "for the 48 px field", never "for the 1 px pixels and 48 px field"
  const pixels = shownUnits("1 µm") === "1 µm" ? `${fmtNumber(g.pixelUm)} µm pixels and ` : "";
  return `${label} is set to ${fmtNumber(num(after.min_diameter_um))} µm for the ${pixels}${fmtNumber(g.fieldUm)} µm field. Set it to the size you look for.`;
}
