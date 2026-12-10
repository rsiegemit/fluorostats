// Stacks the server cannot read (not a TIFF, empty, truncated): known from their thumbnails
// before the run, so a run never starts that would stop at the first of them.

import { basename, listed } from "@/lib/format";
import type { Draft } from "./model";
import type { MappedProblem } from "./problems";

/** "not a TIFF file (it has no TIFF header)" → "not a TIFF file, it has no TIFF header": a reason inside brackets reads once. */
const flat = (reason: string) => reason.replace(/ \(([^()]*)\)$/, ", $1");

/** A reason as a clause, its own closing full stop and the reader's error class dropped ("ValueError: …, so it is not read." → "…, so it is not read"), so a sentence around it ends once. */
const sentence = (reason: string) => reason.replace(/^[A-Za-z]*Error: /, "").replace(/[.\s]+$/, "");


/** One problem per condition with stacks that cannot be read: each file by name with why, and the one way on. */
export function unreadableProblems(draft: Draft, reasons: ReadonlyMap<string, string>): MappedProblem[] {
  if (!reasons.size) return [];
  return draft.conditions.flatMap((c) => {
    const bad = c.stacks.filter((s) => reasons.has(s.path));
    if (!bad.length) return [];
    const named = bad.map((s) => ({ name: basename(s.path), why: sentence(reasons.get(s.path)!) }));
    const text =
      named.length === 1
        ? `${named[0]!.name} cannot be read: ${named[0]!.why}. Leave it out to run the rest.`
        : `${named.length} files cannot be read: ${listed(named.map((f) => `${f.name} (${flat(f.why)})`))}. Leave them out to run the rest.`;
    return [{ text, conditionId: c.id, conditionIds: [c.id], stackIds: bad.map((s) => s.id), blank: false, unreadable: true }];
  });
}

/** A folder analysis's files that cannot be read, as one problem (by path, so Leave them out takes them out of the run). */
export function folderUnreadableProblems(reasons: ReadonlyMap<string, string>): MappedProblem[] {
  if (!reasons.size) return [];
  const named = [...reasons].map(([path, why]) => ({ path, name: basename(path), why: sentence(why) }));
  const text =
    named.length === 1
      ? `${named[0]!.name} cannot be read: ${named[0]!.why}. Leave it out to run the rest.`
      : `${named.length} files cannot be read: ${listed(named.map((f) => `${f.name} (${flat(f.why)})`))}. Leave them out to run the rest.`;
  return [{ text, conditionId: null, conditionIds: [], stackIds: named.map((f) => f.path), blank: false, unreadable: true }];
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
