// The pixel sizes and z-steps a folder run's samples were imaged at (its per-sample table's `voxel_size_um`), said in
// Methods when they differ: smoothing, background subtraction and the minimum object size are set in pixels and
// voxels, so across samples of different sizes they are physically different filters (r14 walk-2 M-a).

import type { Scalar } from "@/api/types";
import { listed, sig3 } from "./format";

/** A recorded voxel size ("(0.8, 0.621, 0.621)": z, y, x; or y, x) as numbers, or null. */
function sizesOf(value: Scalar | undefined): number[] | null {
  if (typeof value !== "string") return null;
  const parts = value.replace(/[()[\]\s]/g, "").split(",").filter(Boolean).map(Number);
  return parts.length >= 2 && parts.every((v) => Number.isFinite(v) && v > 0) ? parts : null;
}

/** "9 pixel sizes (0.621–3.98 µm)": how many distinct values (to three figures) and their range; "" for one or none. */
function spread(values: readonly number[], noun: string): string {
  const distinct = [...new Set(values.map(sig3))].sort((a, b) => a - b);
  return distinct.length > 1 ? `${distinct.length} ${noun} (${distinct[0]}–${distinct[distinct.length - 1]} µm)` : "";
}

/** "9 pixel sizes (0.621–3.98 µm) and 4 z-steps (0.8–5.98 µm)" from a per-sample table, or "" when its samples share
    one of each, or it does not record them. */
export function imagedAtPhrase(columns: readonly string[], rows: readonly (readonly Scalar[])[]): string {
  const at = columns.indexOf("voxel_size_um");
  if (at < 0) return "";
  const sizes = rows.map((r) => sizesOf(r[at])).filter((s): s is number[] => s !== null);
  const pixel = spread(sizes.map((s) => s[s.length - 1]!), "pixel sizes");
  const step = spread(sizes.filter((s) => s.length === 3).map((s) => s[0]!), "z-steps");
  return [pixel, step].filter(Boolean).join(" and ");
}

/** The pixel size a 2D run's images record, "0.621 µm", or its range, "0.5–1 µm"; "" when its table records none. */
export function pixelSizePhrase(columns: readonly string[], rows: readonly (readonly Scalar[])[]): string {
  const at = columns.indexOf("voxel_size_um");
  const sizes = at < 0 ? [] : [...new Set(rows.map((r) => sizesOf(r[at])?.at(-1)).filter((v): v is number => v !== undefined).map(sig3))].sort((a, b) => a - b);
  if (sizes.length === 0) return "";
  return sizes.length === 1 ? `${sizes[0]} µm` : `${sizes[0]}–${sizes[sizes.length - 1]} µm`;
}

/** The unit a 2D run gives its cluster areas in, and the pixel size it took them from (r15 paper N12): px² for images that
    record none (1 µm per pixel assumed, said with the data notes). The size is the images' own ("record"), the size given
    for the run ("given"), or each file's own with the given one for those that record none ("mixed", r37 real-data N3). */
export function areaUnitSentence(pixel: string | undefined, inPixels: boolean, source: "recorded" | "given" | "mixed" = "recorded"): string {
  if (inPixels) return "Cluster areas are given in px², as the images record no pixel size.";
  const from = { recorded: "the pixel size the images record", given: "the pixel size given for the run", mixed: "the pixel size the images record, or the size given for the run for those that record none" }[source];
  return pixel ? `Cluster areas are given in µm², from ${from} (${pixel}).` : "Cluster areas are given in µm².";
}

/** The settings a run set in pixels or voxels, in words ("the smoothing and the minimum object size"); one given in µm in
    their place (a µm³ or µm² size limit, a background radius in µm) is in the sample, never said to be in pixels (r40 M1). */
function pixelSettings(m: Readonly<Record<string, unknown>>): string[] {
  const set = (v: unknown) => typeof v === "number" && v > 0;
  const sizeInUm = set(m.min_size_um3) || set(m.min_size_um2);
  return [set(m.sigma) ? "the smoothing" : "", set(m.bg_radius) && !set(m.bg_radius_um) ? "the background radius" : "", set(m.min_size) && !sizeInUm ? "the minimum object size" : ""].filter(Boolean);
}

/** The Methods sentence on `imagedAt` (`imagedAtPhrase`) for a run with settings `m`, or "" when the samples share one
    scale or no setting is in pixels. */
export function scalesSentence(imagedAt: string | undefined, m: Readonly<Record<string, unknown>>, is3d: boolean): string {
  const settings = pixelSettings(m);
  if (!imagedAt || settings.length === 0) return "";
  const noun = is3d ? "stacks" : "images";
  const are = settings.length === 1 ? "is" : "are";
  const units = is3d ? "pixels and voxels" : "pixels";
  return `The ${noun} were acquired at ${imagedAt}; ${listed(settings)} ${are} set in ${units}, so ${settings.length === 1 ? "it spans" : "they span"} different physical sizes across ${noun}.`;
}
