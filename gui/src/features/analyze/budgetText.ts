// The words for what a preview or a run of a large stack needs (`PreviewEstimate`).

import type { Analysis, PreviewEstimate, Region } from "@/api/types";
import { fmtBytes, fmtNumber } from "@/lib/format";

/** "1,374 × 1,832 pixels": a region's width by its height. */
export const regionSize = ([y0, y1, x0, x1]: Region) => `${fmtNumber(x1 - x0, 0)} × ${fmtNumber(y1 - y0, 0)} pixels`;

/** "about 34 GB of memory, more than the 24 GB this computer allows", or "about 2.1 GB of memory". */
export function memoryText(e: PreviewEstimate): string {
  const need = `about ${fmtBytes(e.peak_bytes)} of memory`;
  return e.fits || e.limit_bytes === null ? need : `${need}, more than the ${fmtBytes(e.limit_bytes)} this computer allows`;
}

/** The pooling setting's name in the analysis's form ("Pool pixels across"). */
export const poolLabel = (a: Analysis) => a.params.find((p) => p.name === "downsample_xy")?.label ?? "pooling";

/** How to make it fit by pooling: "Pool pixels across 3 or more to fit." ("" when pooling cannot). */
export function poolingText(e: PreviewEstimate, label: string): string {
  return e.downsample_xy === null ? "" : `Set ${label} to ${e.downsample_xy} or more to fit, which changes the results.`;
}
