// Checks across an experiment's stacks from how each was imaged (its thumbnail's
// X-Imaging): a stack no analysis of depth can measure (one 2D image, an all-zero or flat
// stack), and stacks imaged at different pixel sizes or with different channels, which
// the run would compare without a word.

import { basename, listed } from "@/lib/format";
import { isBlankName } from "@/features/library/libraryModel";
import type { Imaging } from "./thumbs";

/** The analyses that measure through depth: a single 2D image has none. */
const NEEDS_Z: readonly string[] = ["quant3d", "depth", "domains"];

/**
 * Why each stack cannot be measured by `analysis`, by path: a single 2D image for an analysis of
 * depth, or a measured channel that holds one value everywhere (nothing to segment or normalise).
 */
export function unmeasurable(imaging: ReadonlyMap<string, Imaging>, analysis: string | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const [path, im] of imaging) {
    if (analysis && NEEDS_Z.includes(analysis) && im.shape[1] === 1) out.set(path, "it is a single 2D image, and this analysis measures z-stacks");
    // a file named like a blank may well be flat (no dye): Run asks whether it is a blank, never this
    else if (im.constant !== null && !isBlankName(path)) out.set(path, `every voxel holds ${im.constant}, so there is no signal to measure`);
  }
  return out;
}

/** A pixel size as people read it: three significant figures ("0.828", "3.98"). */
const um = (v: number) => String(Number(v.toPrecision(3)));

/** "3.98 µm (1 stack: a.oib)", or "0.828 µm (6 stacks)". */
const sizeGroup = (size: string, names: readonly string[]) => `${size} µm (${names.length === 1 ? `1 stack: ${names[0]}` : `${names.length} stacks`})`;

/**
 * What the run would compare without a word, a sentence each: calibrated stacks imaged at more than one
 * pixel size (absolute lengths, counts and areas per field differ with the field), and stacks whose
 * channels differ (the channel setting may pick another dye in some). While fewer than `total` stacks have been read,
 * each sentence says how many it is of (never a partial count stated as the whole).
 */
export function imagingNotes(imaging: ReadonlyMap<string, Imaging>, total = imaging.size): string[] {
  const notes = imagingSentences(imaging);
  return imaging.size < total ? notes.map((n) => `${n.slice(0, -1)} (${imaging.size} of ${total} stacks checked so far).`) : notes;
}

function imagingSentences(imaging: ReadonlyMap<string, Imaging>): string[] {
  const notes: string[] = [];
  const bySize = new Map<string, string[]>();
  for (const [path, im] of imaging) if (im.calibrated) bySize.set(um(im.voxel_um[2]), [...(bySize.get(um(im.voxel_um[2])) ?? []), basename(path)]);
  if (bySize.size > 1) {
    const sizes = [...bySize].sort((a, b) => Number(a[0]) - Number(b[0]));
    notes.push(`The stacks were imaged at ${bySize.size} pixel sizes: ${listed(sizes.map(([s, n]) => sizeGroup(s, n)))}. Fractions compare across them; lengths, counts and areas per field depend on the field imaged.`);
  }
  const bySet = new Map<string, string[]>();
  // by their names; a stack whose file names no channel by how many it has, so a missing name is never taken for a match
  const setOf = (im: Imaging) => (im.channels.some(Boolean) ? im.channels.join(" / ") : `${im.shape[0]} unnamed ${im.shape[0] === 1 ? "channel" : "channels"}`);
  for (const [path, im] of imaging) bySet.set(setOf(im), [...(bySet.get(setOf(im)) ?? []), basename(path)]);
  if (bySet.size > 1) {
    const sets = [...bySet].sort((a, b) => b[1].length - a[1].length);
    notes.push(`The stacks carry different channels: ${listed(sets.map(([set, n]) => `${set} in ${n.length === 1 ? n[0] : `${n.length} stacks`}`))}. Check that the measured channel is the same dye in every one.`);
  }
  return notes;
}
