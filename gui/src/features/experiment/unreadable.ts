// Stacks the server cannot read (not a TIFF, empty, truncated): known from their thumbnails
// before the run, so a run never starts that would stop at the first of them.

import { basename, listed } from "@/lib/format";
import type { Draft } from "./model";
import type { MappedProblem } from "./problems";

/** "not a TIFF file (it has no TIFF header)" → "not a TIFF file, it has no TIFF header": a reason inside brackets reads once. */
const flat = (reason: string) => reason.replace(/ \(([^()]*)\)$/, ", $1");

/** A reason as a clause, its own closing full stop and the reader's error class dropped ("ValueError: …, so it is not read." → "…, so it is not read"), so a sentence around it ends once. */
const sentence = (reason: string) => reason.replace(/^[A-Za-z]*Error: /, "").replace(/[.\s]+$/, "");


/** Why `n` files cannot run, of which `unfit` were read but cannot be measured: "cannot be read", "cannot be measured", or "cannot be used" for both. */
export const unusable = (n: number, unfit: number) => (unfit === 0 ? "cannot be read" : unfit === n ? "cannot be measured" : "cannot be used");

/** The files that cannot be used, each by name with why, and the one way on: "cannot be read" (the server could
    not read it), "cannot be measured" when every one was read but is `unfit` (a 2D image, a flat stack). */
function problemText(paths: readonly string[], reasons: ReadonlyMap<string, string>, unfit: ReadonlySet<string>): string {
  const named = paths.map((p) => ({ name: basename(p), why: sentence(reasons.get(p)!) }));
  const verb = unusable(paths.length, paths.filter((p) => unfit.has(p)).length);
  return named.length === 1
    ? `${named[0]!.name} ${verb}: ${named[0]!.why}. Leave it out to run the rest.`
    : `${named.length} files ${verb}: ${listed(named.map((f) => `${f.name} (${flat(f.why)})`))}. Leave them out to run the rest.`;
}

/** One problem per condition with stacks that cannot be read or measured (`unfit`): each file by name with why, and the one way on. */
export function unreadableProblems(draft: Draft, reasons: ReadonlyMap<string, string>, unfit: ReadonlySet<string> = new Set()): MappedProblem[] {
  if (!reasons.size) return [];
  return draft.conditions.flatMap((c) => {
    const bad = c.stacks.filter((s) => reasons.has(s.path));
    if (!bad.length) return [];
    const text = problemText(bad.map((s) => s.path), reasons, unfit);
    return [{ text, conditionId: c.id, conditionIds: [c.id], stackIds: bad.map((s) => s.id), blank: false, unreadable: true, unfit: bad.filter((s) => unfit.has(s.path)).length }];
  });
}

/** A folder analysis's files that cannot be read or measured, as one problem (by path, so Leave them out takes them out of the run). */
export function folderUnreadableProblems(reasons: ReadonlyMap<string, string>, unfit: ReadonlySet<string> = new Set()): MappedProblem[] {
  if (!reasons.size) return [];
  const paths = [...reasons.keys()];
  return [{ text: problemText(paths, reasons, unfit), conditionId: null, conditionIds: [], stackIds: paths, blank: false, unreadable: true, unfit: paths.filter((p) => unfit.has(p)).length }];
}

/** The draft without the stacks that cannot be read: what a run would measure, and so what is counted. */
export function readableDraft(draft: Draft, reasons: ReadonlyMap<string, string>): Draft {
  if (!reasons.size) return draft;
  return { ...draft, conditions: draft.conditions.map((c) => ({ ...c, stacks: c.stacks.filter((s) => !reasons.has(s.path)) })) };
}

/** The draft with only the stacks the server has read so far (their metadata can be asked for); blanks are kept. */
export const onlyRead = (draft: Draft, readable: ReadonlySet<string>): Draft => ({
  ...draft,
  conditions: draft.conditions.map((c) => ({ ...c, stacks: c.stacks.filter((s) => readable.has(s.path)) })),
});
