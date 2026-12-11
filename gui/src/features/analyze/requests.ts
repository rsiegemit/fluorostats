// Settings → preview request bodies, with the fields the catalog says the server's
// request models take (src/fluorostats/gui/preview.py).
// Only set values are sent: the server's models default the rest from the drivers.

import type { Analysis, AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { previewBody } from "@/lib/settingsRequest";

export interface PreviewRequest {
  kind: AnalysisId;
  body: Record<string, unknown>;
}

/** The preview request for an analysis, or null when it has no live preview. `runBlanks`, a depth run's several
    blanks for the stack opened from it, are averaged as the run averaged them. */
export function buildPreviewRequest(analysis: Analysis, values: SettingValues, path: string, blank: string | null, runBlanks: readonly string[] = []): PreviewRequest | null {
  if (!analysis.previewable) return null;
  const several = analysis.id === "depth" && runBlanks.length > 1 ? { blanks: [...runBlanks] } : {};
  return { kind: analysis.id, body: { path, ...(analysis.uses_blank && { blank }), ...several, ...previewBody(analysis, values) } };
}

/** The analyses that measure through depth: one 2D image has none. */
const NEEDS_Z: readonly string[] = ["quant3d", "depth", "domains"];

/**
 * Why `analysis` cannot preview a stack of `slices` z slices, said before asking the server (which would refuse it):
 * a single 2D image for an analysis of depth, a z-stack for 2D coverage. Null when it can; undefined while the
 * stack's slices are not known yet (nothing is asked for until they are). `slices` null: its metadata could not be read.
 */
export function sliceMismatch(analysis: Pick<Analysis, "id" | "title">, name: string, slices: number | null | undefined): { message: string; fix: string } | null | undefined {
  if (analysis.id !== "quant2d" && !NEEDS_Z.includes(analysis.id)) return null;
  if (slices === undefined) return undefined;
  if (slices === null) return null;
  if (analysis.id === "quant2d" && slices > 1) return { message: `${name} is a z-stack of ${slices} slices, and 2D coverage measures 2D images.`, fix: "Choose 3D network and coverage for z-stacks." };
  if (analysis.id !== "quant2d" && slices === 1) return { message: `${name} is a single 2D image, and ${analysis.title} measures z-stacks.`, fix: "Choose 2D coverage for 2D images." };
  return null;
}

/** Why Live/Dead cannot count a stack of one channel (`channels`, once read), with what to choose instead; null when it can or it is not Live/Dead. */
export function channelMismatch(analysis: Pick<Analysis, "id" | "title">, name: string, channels: number | null | undefined): { message: string; fix: string } | null {
  if (analysis.id !== "viability" || channels !== 1) return null;
  return { message: `${name} has one channel, so it has no live and dead channels to count.`, fix: "Choose an analysis of one stain, such as 3D network and coverage." };
}

/** Why `analysis` cannot measure the stack (its slices, else its channels), undefined until its slices are known. */
export function stackMismatch(analysis: Pick<Analysis, "id" | "title">, name: string, slices: number | null | undefined, channels: number | null | undefined) {
  const slice = sliceMismatch(analysis, name, slices);
  return slice === null ? channelMismatch(analysis, name, channels) : slice;
}

/** A stable key for a request: equal keys mean the same computation. */
export const requestKey = (r: PreviewRequest | null) => (r ? `${r.kind}:${JSON.stringify(r.body)}` : "");
