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
  const several = analysis.several_blanks && runBlanks.length > 1 ? { blanks: [...runBlanks] } : {};
  return { kind: analysis.id, body: { path, ...(analysis.uses_blank && { blank }), ...several, ...previewBody(analysis, values) } };
}

type Shape = Pick<Analysis, "title" | "planes" | "found_classes">;

/** Whether an analysis counts live and dead apart, each from its own channel (the catalog's `found_classes`). */
const countsLiveDead = (a: Pick<Analysis, "found_classes">) => !!a.found_classes?.includes("live") && !!a.found_classes.includes("dead");

/** The shape of stack an analysis measures (the catalog's `planes`), null when it takes either. A live/dead count
    takes either (it counts in 2D or 3D) whatever the catalog's default of "3d" says. */
const planesOf = (a: Shape): "2d" | "3d" | null => (countsLiveDead(a) ? null : (a.planes ?? null));

/**
 * Why `analysis` cannot preview a stack of `slices` z slices, said before asking the server (which would refuse it):
 * a single 2D image for an analysis of z-stacks, a z-stack for one of 2D images. Null when it can; undefined while the
 * stack's slices are not known yet (nothing is asked for until they are). `slices` null: its metadata could not be read.
 */
export function sliceMismatch(analysis: Shape, name: string, slices: number | null | undefined): { message: string; fix: string } | null | undefined {
  const planes = planesOf(analysis);
  if (!planes) return null;
  if (slices === undefined) return undefined;
  if (slices === null) return null;
  if (planes === "2d" && slices > 1) return { message: `${name} is a z-stack of ${slices} slices, and ${analysis.title} measures 2D images.`, fix: "Choose an analysis of z-stacks." };
  if (planes === "3d" && slices === 1) return { message: `${name} is a single 2D image, and ${analysis.title} measures z-stacks.`, fix: "Choose an analysis of 2D images." };
  return null;
}

/** Why a live/dead count cannot count a stack of one channel (`channels`, once read), with what to choose instead; null when it can or counts no live and dead. */
export function channelMismatch(analysis: Shape, name: string, channels: number | null | undefined): { message: string; fix: string } | null {
  if (!countsLiveDead(analysis) || channels !== 1) return null;
  return { message: `${name} has one channel, so it has no live and dead channels to count.`, fix: "Choose an analysis of one stain." };
}

/** Why an analysis is greyed in a list of analyses for stacks of `slices` and `channels` ("needs a z-stack", "needs two
    channels"), null when it fits: one rule for Explore's and Experiment's lists (r14 walk-6 N5). */
export function analysisUnfit(analysis: Shape, slices: number | null | undefined, channels: number | null | undefined): string | null {
  if (sliceMismatch(analysis, "", slices)) return slices === 1 ? "needs a z-stack" : "needs 2D images";
  return channelMismatch(analysis, "", channels) ? "needs two channels" : null;
}

/** Why `analysis` cannot measure the stack (its slices, else its channels), undefined until its slices are known. */
export function stackMismatch(analysis: Shape, name: string, slices: number | null | undefined, channels: number | null | undefined) {
  const slice = sliceMismatch(analysis, name, slices);
  return slice === null ? channelMismatch(analysis, name, channels) : slice;
}

/** A stable key for a request: equal keys mean the same computation. */
export const requestKey = (r: PreviewRequest | null) => (r ? `${r.kind}:${JSON.stringify(r.body)}` : "");
