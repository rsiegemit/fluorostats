// Files a run would measure as samples whose names look like blanks (no-dye controls):
// Run asks once whether they are blanks or samples, and never decides it from the name.
// A "Control" condition's "Control 1", "Control 2" are samples; "blank.tif" beside them may not be.

import { basename, dirname, fileStem } from "@/lib/format";
import { isBlankName, isLabelName, isLoneControl, mayBeBlankName, namesControl } from "@/features/library/libraryModel";
import type { Draft } from "./model";
import { ROLE } from "@/api/types";

/** The user's answer: the files are blanks, or samples. */
export type BlankAnswer = "blanks" | "samples";

/** A stack the run would measure as a sample, and the condition it counts in. */
export interface RunStack {
  path: string;
  condition: string;
}

/** A condition holding a file that looks like a blank: its samples kept, and used as blanks. */
export interface ConditionN {
  condition: string;
  kept: number;
  asBlanks: number;
}

export interface BlankQuestion {
  /** The files that look like blanks, in run order. */
  files: string[];
  /** The question's identity: answered once for these files. */
  key: string;
  conditions: ConditionN[];
  /** Why "Use them as blanks" is suggested, or null: "Keep them as samples" is then the choice offered first. */
  suggestBlanks: string | null;
}

/** How a folder run groups a file into a condition (its "condition comes from" setting). */
export function conditionOf(path: string, from: string): string {
  if (from === "filename") return fileStem(basename(path));
  return basename(from === "grandparent" ? dirname(dirname(path)) : dirname(path));
}

/** The stacks a run measures as samples: an experiment's (extra fields aside), or the files of a folder run in their conditions. */
export function runStacks(draft: Draft, manifest: boolean, folderPaths: readonly string[], conditionFrom: string): RunStack[] {
  if (!manifest) return folderPaths.map((path) => ({ path, condition: conditionOf(path, conditionFrom) }));
  return draft.conditions.flatMap((c) => c.stacks.filter((s) => s.role === ROLE.primary).map((s) => ({ path: s.path, condition: c.name })));
}

/** Why the files are suggested as blanks: alone in a folder named like a blank, or just "control" beside other stacks. */
function suggestion(stacks: readonly RunStack[], flagged: ReadonlySet<string>): string | null {
  const files = [...flagged];
  const othersIn = (folder: string) => stacks.some((s) => !flagged.has(s.path) && dirname(s.path) === folder);
  const folders = [...new Set(files.map(dirname))];
  const they = files.length === 1 ? "it is" : "they are";
  // a folder named "Control" is the ambiguous case itself (a Control condition): only "blank" or "no fluo" names a blanks folder
  if (folders.every((f) => isBlankName(f) && !othersIn(f))) return `${they} alone in a folder named like a blank (${folders.map((f) => basename(f)).join(", ")})`;
  if (files.every((p) => /^control$/i.test(fileStem(basename(p))) && othersIn(dirname(p)))) return `${they} named just “control”, beside other stacks`;
  return null;
}

/** The name of the experiment's control condition, or null when none is. */
export const controlName = (draft: Draft): string | null => draft.conditions.find((c) => c.id === draft.control)?.name ?? null;

/** Whether `s` may be a no-dye control by a "control" in its name: named just "control" beside other stacks of its
    condition (asked for any analysis), or, for an analysis that takes blanks, with "control" in its name ("Control 1")
    outside a control condition. A control condition's "Control 1", "Control 2" are its samples: never asked about. */
function namedAsControl(s: RunStack, stacks: readonly RunStack[], blanksUsed: boolean, control: string | null): boolean {
  if (s.condition === control || namesControl(s.condition)) return false;
  if (isLoneControl(s.path) && stacks.some((o) => o.condition === s.condition && o.path !== s.path)) return true;
  return blanksUsed && namesControl(s.path);
}

/** The question to ask before a run of `stacks`, or null when no file looks like a blank: named as one (blank, no
    fluo, unstained, …), or by "control" where that may mean no dye (`namedAsControl`; `control`: the experiment's
    control condition). A label image or mask is ground truth, never a blank (Run asks about it apart). */
export function blankQuestion(stacks: readonly RunStack[], blanksUsed = true, control: string | null = null): BlankQuestion | null {
  const files = stacks
    .filter((s) => !isLabelName(s.path) && (isBlankName(s.path) || mayBeBlankName(s.path) || namedAsControl(s, stacks, blanksUsed, control)))
    .map((s) => s.path);
  if (!files.length) return null;
  const flagged = new Set(files);
  const names = [...new Set(stacks.filter((s) => flagged.has(s.path)).map((s) => s.condition))];
  const conditions = names.map((condition) => {
    const own = stacks.filter((s) => s.condition === condition);
    return { condition, kept: own.length, asBlanks: own.filter((s) => !flagged.has(s.path)).length };
  });
  return { files, key: files.join("\n"), conditions, suggestBlanks: suggestion(stacks, flagged) };
}

const samples = (n: number) => (n === 0 ? "no samples" : n === 1 ? "1 sample" : `${n} samples`);

/** One condition's n either way: "Control: 2 samples if kept, no samples if used as blanks". */
export const conditionLine = (c: ConditionN) => `${c.condition}: ${samples(c.kept)} if kept, ${samples(c.asBlanks)} if used as blanks`;

/** The question's first line: "3 files look like blanks (control.oib, …)." */
export function questionLine(files: readonly string[]): string {
  const names = files.slice(0, 2).map((p) => basename(p));
  const shown = `${names.join(", ")}${files.length > 2 ? ", …" : ""}`;
  return files.length === 1 ? `1 file looks like a blank (${shown}).` : `${files.length} files look like blanks (${shown}).`;
}
