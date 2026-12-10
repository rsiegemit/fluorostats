// "Fill from folders": a data folder whose sub-folders are conditions becomes an
// experiment draft. Blanks are recognised by name (never a numbered "Control 2" among
// numbered siblings: Run asks about those), extra fields are suggested
// (never applied without a click) and everything is in natural order.

import type { Entry, Listing } from "@/api/types";
import { basename, fileStem } from "@/lib/format";
import { isBlankName, naturalCompare } from "@/features/library/libraryModel";
import { orderedSeries } from "@/features/commands/commandModel";
import { type Condition, type Draft, count, makeStack, newId } from "./model";
import { CONTROL_SERIES } from "@/lib/color";
import { colorAt } from "./stackEdits";

/** Entries that can be a sample in a batch analysis: z-stacks, never a label image or mask (ground truth). */
const isVolume = (e: Entry) => e.kind === "volume" && !e.labels;

/**
 * Why each stem looks like an extra field rather than a sample, keyed by stem: a short
 * question that follows the stack's name ("dextran 1_2: second field of dextran 1?").
 * - a numbered field ("field 2", "fov 3", "pos 2"; field 1 is the sample);
 * - an underscore repeat ("dextran 1_2") of a sample that is there ("dextran 1"); numbered
 *   replicates with no such sample ("4h_1", "4h_2", …) are samples, never extra fields;
 * - another image of a numbered sample ("dextran 3 dim" beside "dextran 3"); when the other
 *   image's name says it is the one to keep ("dextran 3 better", "best", "good", "final"),
 *   the plain sample is the extra field instead.
 * Nothing is suggested when marking it all would leave fewer than three samples.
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
    if (under && Number(under[2]) > 1 && have.has(under[1]!.toLowerCase())) {
      out.set(stem, `second field of ${under[1]}?`);
      continue;
    }
    const sample = /^(\D*\d+)\b/.exec(stem)?.[1];
    if (sample && sample.length < stem.length && have.has(sample.toLowerCase())) {
      // a "better", "best", "good" or "final" image is the one kept: the plain one is the extra field
      const keeper = KEEPER.test(stem.slice(sample.length));
      out.set(keeper ? (stems.find((st) => st.toLowerCase() === sample.toLowerCase()) ?? sample) : stem, keeper ? `an earlier image of ${stem}?` : `another field of ${sample}?`);
    }
  }
  return stems.length - out.size < MIN_SAMPLES ? new Map() : out;
}

/** Words in a second image's name that mark it as the one kept. */
const KEEPER = /\b(?:better|best|good|final)\b/i;

/** The fewest samples a condition keeps when its suggested extra fields are marked. */
export const MIN_SAMPLES = 3;

/** A stack's name without its replicate number: "12 h (2)" → "12 h", "4h_3" → "4h", "Day 1 (1)" → "Day 1". */
const replicateGroup = (path: string) => fileStem(basename(path)).replace(/[\s_-]*(?:\(\d+\)|\d+)$/, "").trim();

/**
 * A flat folder's samples split into conditions by name ("4h_1…", "12 h (1)…"): only
 * when that makes two or more conditions of at least two stacks each, else null.
 */
function splitByName(samples: string[]): [string, string[]][] | null {
  const groups = new Map<string, string[]>();
  for (const p of samples) {
    const key = replicateGroup(p);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const named = [...groups].filter(([key]) => key);
  if (named.length < 2 || named.length !== groups.size || named.some(([, ps]) => ps.length < 2)) return null;
  return named.sort(([a], [b]) => naturalCompare(a, b));
}

/** The words of a blank's name that can name a material ("Lab Gel blank (2)" → lab, gel). */
const materialWords = (path: string) =>
  fileStem(basename(path))
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1 && !/^(?:blank|control|ctrl|no|fluo|fluoro|fluorescence)$/.test(w));

/** The shared blanks a condition takes: those whose names share a word with the condition's (its material), else all of them. */
function blanksNamedFor(condition: string, blanks: string[]): string[] {
  const words = new Set(condition.toLowerCase().split(/[^a-z]+/));
  const named = blanks.filter((b) => materialWords(b).some((w) => words.has(w)));
  return named.length ? named : blanks;
}

/** A stack's name ends in a replicate number ("Control 2", "control (2)", "s3"). */
const isNumbered = (path: string) => replicateGroup(path) !== fileStem(basename(path));

/** "Control 2" among numbered siblings ("Control 1", "s3"): a Control condition's sample, as likely as a blank, so fill
    never takes it for a blank by its name; it stays a sample and Run asks which it is. */
function numberedControl(path: string, siblings: readonly string[]): boolean {
  const stem = fileStem(basename(path));
  return /control/i.test(stem) && !/blank|no.?fluo/i.test(stem) && isNumbered(path) && siblings.some((p) => p !== path && isNumbered(p));
}

/** The stacks of one folder that fill takes for blanks by their names. */
const blanksAmong = (paths: readonly string[]) => paths.filter((p) => isBlankName(p) && !numberedControl(p, paths));

/** Whether a flat folder's stacks name two or more conditions ("Day 1 (1)", "Day 5 (1)", …). */
export const splitsByName = (paths: readonly string[]) => {
  const blanks = blanksAmong(paths);
  return splitByName(paths.filter((p) => !blanks.includes(p))) !== null;
};

export interface Filled {
  draft: Draft;
  /** What the fill could not use, in plain words. */
  notes: string[];
}

function conditionFrom(name: string, color: number, volumes: string[], sharedBlanks: string[]): Condition {
  const blanks = blanksAmong(volumes);
  const samples = volumes.filter((p) => !blanks.includes(p)).sort((a, b) => naturalCompare(fileStem(basename(a)), fileStem(basename(b))));
  const extras = suggestExtras(samples.map((p) => fileStem(basename(p))));
  return {
    id: newId("c"),
    name,
    color: colorAt(color),
    blanks: blanks.length ? blanks : blanksNamedFor(name, sharedBlanks),
    stacks: samples.map((p) => makeStack(p, extras.get(fileStem(basename(p))) ?? null)),
  };
}

/**
 * Conditions from a folder listing and the listings of its sub-folders.
 * Each sub-folder with stacks is one condition; stacks beside the sub-folders
 * are ignored except blanks, which are shared by conditions without their own.
 * A folder of stacks with no sub-folders is split by name ("4h_1", "12 h (1)") when the
 * names make two or more groups of replicates, each sharing the folder's blanks; otherwise
 * it becomes a single condition.
 */
export function conditionsFromFolders(root: Listing, subs: Listing[]): Filled {
  const notes: string[] = [];
  const byPath = new Map(subs.map((l) => [l.path, l]));
  const sorted = root.entries.filter((e) => e.kind === "folder").sort((a, b) => naturalCompare(a.name, b.name));
  // a dose or time series (a base gel, ALMA 0.5 %, 1 %, 1.5 %) in its own order, the base first, as its trend and every board read it
  const series = orderedSeries(sorted.map((f) => f.name), null);
  const folders = series ? series.map((name) => sorted.find((f) => f.name === name)!) : sorted;
  const topVolumes = root.entries.filter(isVolume).map((e) => e.path);
  const sharedBlanks = blanksAmong(topVolumes);

  const conditions: Condition[] = [];
  const empty: string[] = [];
  for (const f of folders) {
    const listing = byPath.get(f.path);
    const volumes = (listing?.entries ?? []).filter(isVolume).map((e) => e.path);
    if (!volumes.length) {
      empty.push(f.name);
      continue;
    }
    conditions.push(conditionFrom(f.name, conditions.length, volumes, sharedBlanks));
  }

  if (empty.length) notes.push(empty.length === 1 ? `${empty[0]} has no stacks, so it was left out.` : `${empty.length} folders have no stacks, so they were left out.`);
  const split = conditions.length ? null : splitByName(topVolumes.filter((p) => !sharedBlanks.includes(p)));
  if (split) {
    for (const [name, paths] of split) conditions.push(conditionFrom(name, conditions.length, paths, sharedBlanks));
    notes.push(`The folder has no sub-folders, so its stacks were split into conditions by name: ${split.map(([n]) => n).join(", ")}.`);
  } else if (!conditions.length && topVolumes.length) {
    conditions.push(conditionFrom(basename(root.path), 0, topVolumes, []));
  } else {
    const ignored = topVolumes.filter((p) => !sharedBlanks.includes(p));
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
