import type { Table } from "@/api/types";
import type { Contrast } from "../summaryModel";
import { testsOf } from "./words";

/** How close two samples' µm²-per-px factors are to be one pixel size. */
const SAME_SCALE = 1e-9;

/**
 * The tests of a measure in µm² ("mean_cluster_area_um2") that the run made of its twin in pixels ("…_px"), as the
 * µm² measure's own (r13 ood M3): when every sample's µm² value is its pixel value times one same factor (one pixel
 * size), each rank test (p, q, Cliff's δ, U) of the one is the other's, so the board gives the µm² row its verdict and
 * never "Tested in px". None when the measure is tested itself, has no tested twin, or the samples differ in pixel size.
 */
export function twinTests(tests: readonly Contrast[], table: Table, column: string): Contrast[] {
  if (!column.endsWith("_um2")) return [];
  const twin = `${column.slice(0, -"_um2".length)}_px`;
  const theirs = testsOf(tests, twin);
  const a = table.columns.indexOf(column);
  const b = table.columns.indexOf(twin);
  if (!theirs.length || a < 0 || b < 0) return [];
  const ratios = table.rows.flatMap((r) => {
    const [um2, px] = [r[a], r[b]];
    return typeof um2 === "number" && typeof px === "number" && Number.isFinite(um2) && Number.isFinite(px) && px > 0 ? [um2 / px] : [];
  });
  const first = ratios[0];
  if (first === undefined || !(first > 0) || ratios.some((x) => Math.abs(x - first) > SAME_SCALE * first)) return [];
  return theirs.map((t) => ({ ...t, metric: column }));
}
