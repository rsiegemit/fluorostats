// "Fill from folders": a data folder whose sub-folders are conditions becomes an
// experiment draft. Blanks are recognised by name, extra fields are suggested
// (never applied without a click) and everything is in natural order.

import type { Entry, Listing } from "@/api/types";
import { basename } from "@/lib/format";
import { naturalCompare } from "@/features/library/libraryModel";
import { type Condition, type Draft, makeStack, newId, stemOf } from "./model";
import { SERIES_COUNT } from "@/lib/color";

/** A blank (no-dye) control, by its file name. */
export const BLANK_RE = /control|blank|no.?fluo/i;

export const isBlankName = (path: string) => BLANK_RE.test(stemOf(path));

/** Entries that can be a sample in a batch analysis (z-stacks). */
const isVolume = (e: Entry) => e.kind === "volume";

/**
 * Why each stem looks like an extra field rather than a sample, keyed by stem.
 * - a numbered field ("field 2", "fov 3", "pos 2"; field 1 is the sample);
 * - an underscore repeat ("dextran 1_2") – a second field of "dextran 1";
 * - another image of a numbered sample ("dextran 3 better" beside "dextran 3").
 */
export function suggestExtras(stems: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const have = new Set(stems.map((s) => s.toLowerCase()));
  for (const stem of stems) {
    const field = /\b(?:field|fov|pos(?:ition)?)[\s_-]*(\d+)\b/i.exec(stem);
    if (field && Number(field[1]) > 1) {
      out.set(stem, `Looks like field ${field[1]}, an extra field of the same sample.`);
      continue;
    }
    const under = /^(.*\S)_(\d+)$/.exec(stem);
    if (under && Number(under[2]) > 1) {
      const base = under[1]!;
      out.set(
        stem,
        have.has(base.toLowerCase())
          ? `Looks like a second field of ${base}.`
          : `Looks like field ${under[2]} of an earlier sample.`,
      );
      continue;
    }
    const sample = /^(\D*\d+)\b/.exec(stem)?.[1];
    if (sample && sample.length < stem.length && have.has(sample.toLowerCase())) {
      out.set(stem, `Another image of ${sample}. Keep one as the sample and mark the other extra.`);
    }
  }
  return out;
}

export interface Filled {
  draft: Draft;
  /** What the fill could not use, in plain words. */
  notes: string[];
}

function conditionFrom(name: string, color: number, volumes: string[], sharedBlanks: string[]): Condition {
  const blanks = volumes.filter(isBlankName);
  const samples = volumes.filter((p) => !isBlankName(p)).sort((a, b) => naturalCompare(stemOf(a), stemOf(b)));
  const extras = suggestExtras(samples.map(stemOf));
  return {
    id: newId("c"),
    name,
    color: color % SERIES_COUNT,
    blanks: blanks.length ? blanks : sharedBlanks,
    stacks: samples.map((p) => makeStack(p, extras.get(stemOf(p)) ?? null)),
  };
}

/**
 * Conditions from a folder listing and the listings of its sub-folders.
 * Each sub-folder with stacks is one condition; stacks beside the sub-folders
 * are ignored except blanks, which are shared by conditions without their own.
 * A folder of stacks with no sub-folders becomes a single condition.
 */
export function conditionsFromFolders(root: Listing, subs: Listing[]): Filled {
  const notes: string[] = [];
  const byPath = new Map(subs.map((l) => [l.path, l]));
  const folders = root.entries
    .filter((e) => e.kind === "folder")
    .sort((a, b) => naturalCompare(a.name, b.name));
  const topVolumes = root.entries.filter(isVolume).map((e) => e.path);
  const sharedBlanks = topVolumes.filter(isBlankName);

  const conditions: Condition[] = [];
  for (const f of folders) {
    const listing = byPath.get(f.path);
    const volumes = (listing?.entries ?? []).filter(isVolume).map((e) => e.path);
    if (!volumes.length) {
      notes.push(`${f.name} has no stacks, so it was left out.`);
      continue;
    }
    conditions.push(conditionFrom(f.name, conditions.length, volumes, sharedBlanks));
  }

  if (!conditions.length && topVolumes.length) {
    conditions.push(conditionFrom(basename(root.path), 0, topVolumes, []));
  } else {
    const ignored = topVolumes.filter((p) => !isBlankName(p));
    if (ignored.length && conditions.length)
      notes.push(
        `${ignored.length === 1 ? basename(ignored[0]!) : `${ignored.length} stacks`} beside the condition folders ${ignored.length === 1 ? "was" : "were"} left out.`,
      );
  }
  return { draft: { conditions, folder: root.path }, notes };
}
