// "Fill from folders": a data folder whose sub-folders are conditions becomes an
// experiment draft. Blanks are recognised by name, extra fields are suggested
// (never applied without a click) and everything is in natural order.

import type { Entry, Listing } from "@/api/types";
import { basename, fileStem } from "@/lib/format";
import { isBlankName, naturalCompare } from "@/features/library/libraryModel";
import { type Condition, type Draft, count, makeStack, newId } from "./model";
import { CONTROL_SERIES } from "@/lib/color";
import { colorAt } from "./stackEdits";

/** Entries that can be a sample in a batch analysis (z-stacks). */
const isVolume = (e: Entry) => e.kind === "volume";

/**
 * Why each stem looks like an extra field rather than a sample, keyed by stem: a short
 * question that follows the stack's name ("dextran 1_2: second field of dextran 1?").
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
      out.set(stem, `field ${field[1]} of the same sample?`);
      continue;
    }
    const under = /^(.*\S)_(\d+)$/.exec(stem);
    if (under && Number(under[2]) > 1) {
      const base = under[1]!;
      out.set(
        stem,
        have.has(base.toLowerCase())
          ? `second field of ${base}?`
          : `field ${under[2]} of an earlier sample?`,
      );
      continue;
    }
    const sample = /^(\D*\d+)\b/.exec(stem)?.[1];
    if (sample && sample.length < stem.length && have.has(sample.toLowerCase())) {
      out.set(stem, `another field of ${sample}?`);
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
  const samples = volumes.filter((p) => !isBlankName(p)).sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))));
  const extras = suggestExtras(samples.map((p) => fileStem(basename(p))));
  return {
    id: newId("c"),
    name,
    color: colorAt(color),
    blanks: blanks.length ? blanks : sharedBlanks,
    stacks: samples.map((p) => makeStack(p, extras.get(fileStem(basename(p))) ?? null)),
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
  return { draft: withControl(conditions, root.path), notes };
}

/** What a fill makes, in a few words: "4 conditions, 15 stacks". */
export function fillSummary({ draft }: Filled): string {
  const n = draft.conditions.length;
  if (n === 0) return "No stacks here or in its sub-folders";
  const stacks = draft.conditions.reduce((a, c) => a + c.stacks.length, 0);
  return `${count(n, "condition")}, ${count(stacks, "stack")}`;
}

/** A folder name that says it is the control ("Control", "ctrl", "untreated", "vehicle", "mock"). */
export const isControlName = (name: string) => /\b(?:control|ctrl|untreated|vehicle|mock)\b/i.test(name);

/** The conditions with the one named as the control (if exactly one is) first and in the control's grey. */
function withControl(conditions: Condition[], folder: string): Draft {
  const named = conditions.filter((c) => isControlName(c.name));
  if (named.length !== 1 || conditions.length < 2) return { conditions, folder, control: null };
  const control = named[0]!;
  const rest = conditions.filter((c) => c !== control).map((c, i) => ({ ...c, color: colorAt(i) }));
  return { conditions: [{ ...control, color: CONTROL_SERIES }, ...rest], folder, control: control.id };
}
