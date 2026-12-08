// Settings → preview request bodies, field for field as the server's Pydantic
// models expect them (src/fluorostats/gui/preview.py: Quant3DIn, DomainsIn, DepthIn).

import type { AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { asFinite } from "@/lib/format";

export type PreviewKind = "domains" | "quant3d" | "depth";

export interface PreviewRequest {
  kind: PreviewKind;
  body: Record<string, unknown>;
}

/** Domains run on a grid pooled this many times in Y and X (the batch default). */
export const DOMAINS_DOWNSAMPLE_XY = 2;
/** Diameter from which a structure counts as large (the batch default). */
export const LARGE_DIAMETER_UM = 50;

const PREVIEWABLE: readonly AnalysisId[] = ["domains", "quant3d", "depth"];

export const hasPreview = (id: AnalysisId): id is PreviewKind => PREVIEWABLE.includes(id);

/** Analyses whose batch run takes a blank (no-dye) stack per condition. */
export const usesBlank = (id: AnalysisId) => id === "domains" || id === "depth";

const num = (v: unknown, fallback: number) => asFinite(v) ?? fallback;
const str = (v: unknown, fallback: string) => (typeof v === "string" && v !== "" ? v : fallback);
const channelIndex = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);

const DOMAIN_PARAMS = ["enrich", "n_sigma", "min_signal_fraction", "min_diameter_um", "background_sigma_um", "split_min_distance_um"] as const;

/** Settings the server would reject, in words that say how to fix them. Empty when fine. */
export function settingProblems(id: AnalysisId, values: SettingValues): string[] {
  if (id === "depth" && values.surface === "detect" && values.reducer !== undefined && values.reducer !== "mean") {
    return ["Automatic surface detection works with the mean slice average only. Set Slice average to mean, or Gel surface to First slice."];
  }
  return [];
}

/** The preview request for an analysis, or null when it has no live preview. */
export function buildPreviewRequest(id: AnalysisId, values: SettingValues, path: string, blank: string | null): PreviewRequest | null {
  if (id === "quant3d") {
    return {
      kind: "quant3d",
      body: {
        path,
        channel: typeof values.channel === "number" ? values.channel : null,
        threshold: str(values.threshold, "otsu"),
        threshold_scale: num(values.threshold_scale, 0.9),
        min_size: num(values.min_size, 64),
        sigma: num(values.sigma, 1),
        bg_radius: num(values.bg_radius, 0),
        opening: str(values.opening, "ball"),
        // The catalog's "no_skeleton" switch is already inverted: on means measure.
        measure_skeleton: Boolean(values.no_skeleton),
        prune: Boolean(values.prune),
        min_branch_length: num(values.min_branch_length, 5),
      },
    };
  }
  if (id === "domains") {
    const params: Record<string, number> = {};
    for (const k of DOMAIN_PARAMS) if (typeof values[k] === "number") params[k] = values[k] as number;
    return {
      kind: "domains",
      body: {
        path,
        blank,
        channel: channelIndex(values.channel),
        surface: str(values.surface, "detect"),
        downsample_xy: DOMAINS_DOWNSAMPLE_XY,
        large_diameter_um: LARGE_DIAMETER_UM,
        params,
      },
    };
  }
  if (id === "depth") {
    return {
      kind: "depth",
      body: {
        path,
        blank,
        channel: channelIndex(values.channel),
        surface: str(values.surface, "first_slice"),
        n_surface: num(values.n_surface, 3),
        reducer: str(values.reducer, "mean"),
      },
    };
  }
  return null;
}

/** A stable key for a request: equal keys mean the same computation. */
export const requestKey = (r: PreviewRequest | null) => (r ? `${r.kind}:${JSON.stringify(r.body)}` : "");
