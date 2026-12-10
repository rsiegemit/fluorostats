// Before a live preview of a large stack starts: what it would need, and whether to
// preview a central region of the stack instead of all of it.

import { useState } from "react";
import { usePreviewEstimate } from "@/api/hooks";
import type { Analysis, PreviewEstimate, Region } from "@/api/types";
import type { SettingValues } from "@/components";
import type { PreviewRequest } from "./requests";

export interface PreviewBudget {
  estimate: PreviewEstimate | null;
  /** False while the stack's needs are still being worked out: the preview waits for them. */
  settled: boolean;
  /** The central region the preview runs on; null for the whole stack. */
  region: Region | null;
  /** The whole stack was asked for although it does not fit. */
  whole: boolean;
  setWhole: (whole: boolean) => void;
  /** How long the preview is expected to take (s), from its size; null when unknown. */
  seconds: number | null;
}

/** The pooling a request will use: the form's value, or the analysis's default when it has none. */
export const pooling = (values: SettingValues): number | undefined => {
  const v = values.downsample_xy;
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
};

/** `req` on `region` of its stack only; as it is without a region. */
export const withRegion = (req: PreviewRequest | null, region: Region | null): PreviewRequest | null =>
  req && region ? { ...req, body: { ...req.body, region } } : req;

/** Only analyses whose preview can pool pixels have a memory estimate (3D network, rounded structures). */
export const hasBudget = (analysis: Analysis) => (analysis.preview_fields ?? []).includes("downsample_xy");

/**
 * The estimate of a preview of `analysis` on the stack at `path`, and the central
 * region it runs on when the whole stack would need more memory than this computer
 * allows (unless the whole stack was asked for).
 */
export function usePreviewBudget(analysis: Analysis, values: SettingValues, path: string): PreviewBudget {
  const kind = hasBudget(analysis) ? analysis.id : null;
  const query = usePreviewEstimate(kind, path, pooling(values));
  const scope = `${path}\n${analysis.id}`;
  const [wholeFor, setWholeFor] = useState<string | null>(null);
  const whole = wholeFor === scope;
  const estimate = query.data ?? null;
  const region = estimate && !estimate.fits && !whole ? estimate.region : null;
  return {
    estimate,
    settled: !kind || !query.isPending,
    region,
    whole,
    setWhole: (on) => setWholeFor(on ? scope : null),
    seconds: estimate ? (region ? estimate.region_seconds : estimate.seconds) : null,
  };
}
