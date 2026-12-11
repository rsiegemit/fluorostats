// Stacks the server cannot read (not a TIFF, empty, truncated): known from their thumbnails
// before the run, so a run never starts that would stop at the first of them.

import { basename, listed } from "@/lib/format";
import type { Draft } from "./model";
import type { MappedProblem } from "./problems";

/** "not a TIFF file (it has no TIFF header)" → "not a TIFF file, it has no TIFF header": a reason inside brackets reads once. */
const flat = (reason: string) => reason.replace(/ \(([^()]*)\)$/, ", $1");

/** A reason as a clause, its own closing full stop and the reader's error class dropped ("ValueError: …, so it is not read." → "…, so it is not read"), so a sentence around it ends once. */
const sentence = (reason: string) => reason.replace(/^[A-Za-z]*Error: /, "").replace(/[.\s]+$/, "");


/** A depth profile whose first slices hold nothing to normalise to (`depth.normalize_to_surface`), as the server says it. */
const NO_SURFACE_SIGNAL = /^near-surface reference is \S+ \(non-positive or NaN\); cannot normalise/;

/** A reason in words: the server's own words for a profile with nothing to normalise to are the engine's, not a reader's. */
const said = (reason: string, blanks: boolean) =>
  NO_SURFACE_SIGNAL.test(reason.trim())
    ? `its first slices hold no signal${blanks ? " after the blank is subtracted" : ""}, so its profile cannot be normalised`
    : sentence(reason);

/** Why `n` files cannot run, of which `unfit` were read but cannot be measured: "cannot be read", "cannot be measured", or "cannot be used" for both. */
export const unusable = (n: number, unfit: number) => (unfit === 0 ? "cannot be read" : unfit === n ? "cannot be measured" : "cannot be used");

/** The files that cannot be used, each by name with why, and the one way on: "cannot be read" (the server could
    not read it), "cannot be measured" when every one was read but is `unfit` (a 2D image, a flat stack). */
function problemText(paths: readonly string[], reasons: ReadonlyMap<string, string>, unfit: ReadonlySet<string>, blanks: boolean): string {
  const named = paths.map((p) => ({ name: basename(p), why: said(reasons.get(p)!, blanks) }));
  const verb = unusable(paths.length, paths.filter((p) => unfit.has(p)).length);
  return named.length === 1
    ? `${named[0]!.name} ${verb}: ${named[0]!.why}. Leave it out to run the rest.`
    : `${named.length} files ${verb}: ${listed(named.map((f) => `${f.name} (${flat(f.why)})`))}. Leave them out to run the rest.`;
}

/** Every file of a condition fails only for its blank: each by name, and the blank as the one way on. */
function blanklessText(paths: readonly string[]): string {
  const one = paths.length === 1;
  const who = one ? basename(paths[0]!) : `${paths.length} files (${listed(paths.map(basename))})`;
  return `The first slices of ${who} hold no signal after the blank is subtracted, so ${one ? "its profile" : "their profiles"} cannot be normalised. Remove the blank to measure ${one ? "it" : "them"} without it.`;
}

/** Nothing in a condition can be measured: why, file by file, and removing the condition as the way on. */
function wholeText(condition: string, analysis: string | undefined, paths: readonly string[], reasons: ReadonlyMap<string, string>, blanks: boolean): string {
  const named = paths.map((p) => ({ name: basename(p), why: said(reasons.get(p)!, blanks) }));
  const why = named.length === 1 ? `${named[0]!.name}: ${named[0]!.why}` : listed(named.map((f) => `${f.name} (${flat(f.why)})`));
  return `Nothing in ${condition || "this condition"} can be measured${analysis ? ` by ${analysis}` : ""}: ${why}. Remove the condition.`;
}

/** One problem per condition with stacks that cannot be read or measured (`unfit`): each file by name with why, and the one
    way on: leave them out; remove the blank when it alone leaves nothing to normalise to; remove the condition when
    nothing in it can be measured by `analysis` (its title). */
export function unreadableProblems(draft: Draft, reasons: ReadonlyMap<string, string>, unfit: ReadonlySet<string> = new Set(), analysis?: string): MappedProblem[] {
  if (!reasons.size) return [];
  return draft.conditions.flatMap((c) => {
    const bad = c.stacks.filter((s) => reasons.has(s.path));
    if (!bad.length) return [];
    const paths = bad.map((s) => s.path);
    const blanks = c.blanks.length > 0;
    const blankless = blanks && paths.every((p) => NO_SURFACE_SIGNAL.test(reasons.get(p)!.trim()));
    const whole = !blankless && new Set(paths).size === new Set(c.stacks.map((s) => s.path)).size;
    const text = blankless ? blanklessText([...new Set(paths)]) : whole ? wholeText(c.name.trim(), analysis, [...new Set(paths)], reasons, blanks) : problemText(paths, reasons, unfit, blanks);
    const base = { text, conditionId: c.id, conditionIds: [c.id], stackIds: bad.map((s) => s.id), blank: false, unreadable: true, unfit: bad.filter((s) => unfit.has(s.path)).length };
    return [{ ...base, ...(whole ? { whole } : {}), ...(blankless ? { blankless } : {}) }];
  });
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
