// Settings → preview request bodies, with the fields the catalog says the server's
// request models take (src/fluorostats/gui/preview.py).
// Only set values are sent: the server's models default the rest from the drivers.

import type { Analysis, AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { namesRole } from "@/lib/liveDeadDyes";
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

/** The preview's fields that say how it reads its stack, which a nucleus diameter is estimated on as well (`nucleus.DiameterIn`). */
const READING = ["time_points", "pixel_size_um", "z_step_um", "channel", "downsample_xy", "auto_crop"];

/** The request for the nucleus diameter of the stack at `path`, read as its preview reads it; measured in pixels
    (`inPixels`) while its units show so, the stack recording no pixel size. */
export function diameterRequest(analysis: Analysis, values: SettingValues, path: string, inPixels: boolean): Record<string, unknown> {
  const reading = previewBody(analysis, values);
  return { path, kind: analysis.id, in_pixels: inPixels, ...Object.fromEntries(READING.filter((k) => k in reading).map((k) => [k, reading[k]])) };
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

/** The stack files an analysis of z-stacks or Live/Dead reads (`io.VOLUME_SUFFIXES`), in words. */
export const STACK_FORMATS = "TIFF, OIB, CZI, LIF or ND2 files";

/** Why an analysis that reads stack files cannot read a single picture (PNG, JPEG, BMP: `StackMeta.picture`), which only an
    analysis of 2D images reads; null when it can (r15 Live/Dead R15-4). */
export function pictureMismatch(analysis: Shape, name: string, picture: boolean | undefined): { message: string; fix: string } | null {
  if (!picture || analysis.planes === "2d") return null;
  return { message: `${name} is a single picture, and ${analysis.title} reads ${STACK_FORMATS}.`, fix: "Choose an analysis of 2D images." };
}

/** Why a live/dead count cannot count a stack of one channel (`channels`, once read), with what to choose instead; null when it can or counts no live and dead. */
export function channelMismatch(analysis: Shape, name: string, channels: number | null | undefined): { message: string; fix: string } | null {
  if (!countsLiveDead(analysis) || channels !== 1) return null;
  return { message: `${name} has one channel, so it has no live and dead channels to count.`, fix: "Choose an analysis of one stain." };
}

/** Why an analysis is greyed in a list of analyses for stacks of `slices` and `channels` ("needs a z-stack", "needs two
    channels"), null when it fits: one rule for Explore's and Experiment's lists (r14 walk-6 N5). */
export function analysisUnfit(analysis: Shape, slices: number | null | undefined, channels: number | null | undefined, picture?: boolean): string | null {
  if (sliceMismatch(analysis, "", slices)) return slices === 1 ? "needs a z-stack" : "needs 2D images";
  if (pictureMismatch(analysis, "", picture)) return `needs ${STACK_FORMATS}`;
  return channelMismatch(analysis, "", channels) ? "needs two channels" : null;
}

/** A channel name that says only its place ("C1", "CH0", "Channel 2"), as a file or the loader names an unnamed one. */
const PLACE_NAME = /^\s*(c|ch|channel)\s*\d+\s*$/i;

/**
 * Why a live/dead count computes no viability on a stack whose channels are all named, none of them for a live or a dead
 * stain (an immunostain: AF405, AF488, AF568), while that role is left to the engine: it would take the role's channel by
 * place and give a viability of stains that are none (r14 walk-2 L-c). Null when it can, when a channel is unnamed (its
 * stain is unknown: the engine's caveat says so), or the role's channel was chosen in the settings.
 */
export function dyeMismatch(analysis: Shape, name: string, names: readonly string[] | undefined, values: Readonly<Record<string, unknown>>): { message: string; fix: string } | null {
  if (!countsLiveDead(analysis) || !names?.length || names.some((n) => !n.trim() || PLACE_NAME.test(n))) return null;
  const missing = (["live", "dead"] as const).filter((role) => values[`${role}_channel`] == null && !names.some((n) => namesRole(role, n)));
  if (!missing.length) return null;
  const roles = missing.join(" or ");
  return {
    message: `No channel of ${name} is named for a ${roles} stain (${names.join(", ")}), so no viability is computed from it.`,
    fix: `Choose the ${missing.length > 1 ? "live and dead channels" : `${roles} channel`} under Settings if the stack is a Live/Dead stain, or an analysis of other stains.`,
  };
}

/** Why `analysis` cannot measure the stack (its slices, else its format or channels), undefined until its slices are known. */
export function stackMismatch(analysis: Shape, name: string, slices: number | null | undefined, channels: number | null | undefined, picture?: boolean) {
  const slice = sliceMismatch(analysis, name, slices);
  return slice === null ? (pictureMismatch(analysis, name, picture) ?? channelMismatch(analysis, name, channels)) : slice;
}

/** A stable key for a request: equal keys mean the same computation. */
export const requestKey = (r: PreviewRequest | null) => (r ? `${r.kind}:${JSON.stringify(r.body)}` : "");
