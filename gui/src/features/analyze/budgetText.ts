// The words for what a preview or a run of a large stack needs (`PreviewEstimate`).

import type { Analysis, PreviewEstimate, Region } from "@/api/types";
import { fmtBytes, fmtNumber } from "@/lib/format";

/** "1,374 × 1,832 pixels": a region's width by its height. */
export const regionSize = ([y0, y1, x0, x1]: Region) => `${fmtNumber(x1 - x0, 0)} × ${fmtNumber(y1 - y0, 0)} pixels`;

/**
 * "about 34 GB of memory, more than the 24 GB this computer allows" (the whole peak, against the limit), or "about
 * 2.1 GB of memory": what the stack and its analysis add, never the program's own memory (a 330 KB stack needs MB, not 300 MB).
 */
export function memoryText(e: PreviewEstimate): string {
  if (e.fits || e.limit_bytes === null) return `about ${fmtBytes(e.analysis_bytes)} of memory`;
  return `about ${fmtBytes(e.peak_bytes)} of memory, more than the ${fmtBytes(e.limit_bytes)} this computer allows`;
}

/** `fmtBytes` whole from 10 of a unit up ("472 MB", "3.4 MB"), for a line with little room. */
function roughBytes(bytes: number): string {
  const text = fmtBytes(bytes);
  return /^\d{2,}\./.test(text) ? text.replace(/^([\d,]+)\.(\d)/, (_, whole: string, tenth: string) => String(Number(whole.replace(/,/g, "")) + (Number(tenth) >= 5 ? 1 : 0))) : text;
}

/** The run line's memory beside its button: "472 MB of memory", "34 GB of memory, too big", the figure and what it is of, so it is
    never a bare "1.5 GB". It is the open stack's (`e`), never "each" of the dataset's stacks, which differ in size: the sentence in
    the line's tooltip and screen-reader text says so ("this stack needs about 472 MB of memory", `memoryText`). The line wraps at
    its spaces beside the button rather than end in an ellipsis. */
export function costLine(e: PreviewEstimate): string {
  const fits = e.fits || e.limit_bytes === null;
  return `${roughBytes(fits ? e.analysis_bytes : e.peak_bytes)} of memory${fits ? "" : ", too big"}`;
}

/** The pooling setting's name in the analysis's form ("Pool pixels across"). */
export const poolLabel = (a: Analysis) => a.params.find((p) => p.name === "downsample_xy")?.label ?? "pooling";

/** How to make it fit by pooling: "Pool pixels across 3 or more to fit." ("" when pooling cannot). */
export function poolingText(e: PreviewEstimate, label: string): string {
  return e.downsample_xy === null ? "" : `Set ${label} to ${e.downsample_xy} or more to fit, which changes the results.`;
}
