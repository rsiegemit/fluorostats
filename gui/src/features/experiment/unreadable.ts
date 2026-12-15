// Stacks the server cannot read (not a TIFF, empty, truncated): known from their thumbnails
// before the run, so a run never starts that would stop at the first of them.

import { basename, fileStem, listed } from "@/lib/format";
import { FLAT_FOR_3D, isPlanesReason, isZStackFor2d } from "./imagingChecks";
import type { MappedProblem } from "./problems";
import type { Draft } from "./draft";

/** "not a TIFF file (it has no TIFF header)" → "not a TIFF file, it has no TIFF header": a reason inside brackets reads once. */
const flat = (reason: string) => reason.replace(/ \(([^()]*)\)$/, ", $1");

/** A reason as a clause, its own closing full stop and the reader's error class dropped ("ValueError: …, so it is not read." → "…, so it is not read"), so a sentence around it ends once. */
const sentence = (reason: string) => reason.replace(/^[A-Za-z]*Error: /, "").replace(/[.\s]+$/, "");


/** A depth profile whose first slices hold nothing to normalise to (`depth.normalize_to_surface`), as the server says it. */
const NO_SURFACE_SIGNAL = /^near-surface reference is \S+ \(non-positive or NaN\); cannot normalise/;

/** The depth pre-check's word on the condition's blank itself ("blank b.tif: no slice has a mean > 0 …"): the blank, not the stack, is at fault. */
const BLANK_REASON = /^blank (.+?): (.*)$/;

/** Whether `reason` blames the condition's blank: it leaves no signal to normalise to, or is itself unusable. */
const blamesBlank = (reason: string) => NO_SURFACE_SIGNAL.test(reason.trim()) || BLANK_REASON.test(reason.trim());

/** A reason in words: the server's own words for a profile with nothing to normalise to are the engine's, not a reader's. */
const said = (reason: string, blanks: boolean) =>
  NO_SURFACE_SIGNAL.test(reason.trim())
    ? `its first slices hold no signal${blanks ? " after the blank is subtracted" : ""}, so its profile cannot be normalised`
    : sentence(reason);

/** Why `n` files cannot run, of which `unfit` were read but cannot be measured: "cannot be read", "cannot be measured", or "cannot be used" for both. */
export const unusable = (n: number, unfit: number) => (unfit === 0 ? "cannot be read" : unfit === n ? "cannot be measured" : "cannot be used");

/** A z-stack's plane count in its `zStackFor2d` reason; null for any other reason. */
const planesOf = (why: string) => (isZStackFor2d(why) ? Number(/z-stack of (\d+) planes/.exec(why)![1]) : null);

/** Several files, each with why: those refused only for their shape (z-stacks under an analysis of single images, single
    images under one of z-stacks) said once for all of them, never the same reason file by file (r13 walk-4 N6); the rest
    each by name with its own. */
function whyEach(named: readonly { name: string; why: string }[]): string {
  const stacks = named.filter((f) => planesOf(f.why) !== null);
  const planes = named.filter((f) => f.why === FLAT_FOR_3D);
  const rest = named.filter((f) => !stacks.includes(f) && !planes.includes(f));
  const parts = [
    stacks.length > 1 && `${listed(stacks.map((f) => f.name))} are z-stacks (${listed(stacks.map((f) => String(planesOf(f.why))))} planes), and this analysis measures single 2D images: choose an analysis of z-stacks, or save one plane or a projection of each first`,
    planes.length > 1 && `${listed(planes.map((f) => f.name))} are single 2D images, and this analysis measures z-stacks`,
    ...[...(stacks.length === 1 ? stacks : []), ...(planes.length === 1 ? planes : []), ...rest].map((f) => `${f.name} (${flat(f.why)})`),
  ].filter((p): p is string => !!p);
  return parts.length > 1 && (stacks.length > 1 || planes.length > 1) ? parts.join("; ") : listed(parts);
}

/** The files that cannot be used, each by name with why, and the one way on: "cannot be read" (the server could
    not read it), "cannot be measured" when every one was read but is `unfit` (a 2D image, a flat stack). */
function problemText(paths: readonly string[], reasons: ReadonlyMap<string, string>, unfit: ReadonlySet<string>, blanks: boolean): string {
  const named = paths.map((p) => ({ name: basename(p), why: said(reasons.get(p)!, blanks) }));
  const verb = unusable(paths.length, paths.filter((p) => unfit.has(p)).length);
  return named.length === 1
    ? `${named[0]!.name} ${verb}: ${named[0]!.why}. Leave it out to run the rest.`
    : `${named.length} files ${verb}: ${whyEach(named)}. Leave them out to run the rest.`;
}

/** A picture (PNG, JPEG, BMP) that the run measures in the place of a raw stack it cannot open: one beside it in the same
    condition whose name begins with the stack's, the first case of the package's `preview_of` (the run says the same). */
const PICTURE = /\.(png|jpe?g|bmp)$/i;
const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, "");
const pictureOf = (raw: string, beside: readonly string[]) => {
  const stem = fileStem(basename(raw)).toLowerCase();
  return PICTURE.test(raw) || !stem ? undefined : beside.find((p) => PICTURE.test(p) && folderOf(p) === folderOf(raw) && fileStem(basename(p)).toLowerCase().startsWith(stem));
};

/** What a condition's problem adds when a raw file that cannot be read has its picture beside it, which is measured in its place; "" otherwise. */
function pictureNote(paths: readonly string[], readable: readonly string[]): string {
  const pictures = [...new Set(paths.flatMap((p) => pictureOf(p, readable) ?? []))].map(basename);
  if (!pictures.length) return "";
  return pictures.length === 1 ? ` Its picture, ${pictures[0]}, is measured in its place.` : ` Their pictures, ${listed(pictures)}, are measured in their place.`;
}

/** The files that fail only for their condition's blank: each by name, why, and the blank as the one way on. */
function blanklessText(paths: readonly string[], reasons: ReadonlyMap<string, string>): string {
  const one = paths.length === 1;
  const who = one ? basename(paths[0]!) : `${paths.length} files (${listed(paths.map(basename))})`;
  const them = one ? "it" : "them";
  const blank = paths.map((p) => BLANK_REASON.exec(reasons.get(p)!.trim())).find(Boolean);
  if (blank) return `${who} cannot be measured with the blank ${basename(blank[1]!)}: ${sentence(blank[2]!)}. Remove the blank to measure ${them} without it.`;
  return `The first slices of ${who} hold no signal after the blank is subtracted, so ${one ? "its profile" : "their profiles"} cannot be normalised. Remove the blank to measure ${them} without it.`;
}

/** Nothing in a condition can be measured: why, file by file, and the way on: the analysis that measures files of their
    shape (`fitting`, when their shape is all that stands in the way), else removing the condition. */
function wholeText(condition: string, analysis: string | undefined, paths: readonly string[], reasons: ReadonlyMap<string, string>, blanks: boolean, fitting?: string): string {
  const named = paths.map((p) => ({ name: basename(p), why: said(reasons.get(p)!, blanks) }));
  const why = named.length === 1 ? `${named[0]!.name}: ${named[0]!.why}` : whyEach(named);
  const on = fitting ? `Measure ${named.length === 1 ? "it" : "them"} with ${fitting}, or remove the condition.` : "Remove the condition.";
  return `Nothing in ${condition || "this condition"} can be measured${analysis ? ` by ${analysis}` : ""}: ${why}. ${on}`;
}

/** One problem per condition with stacks that cannot be read or measured (`unfit`): each file by name with why, and the one
    way on: leave them out; remove the blank when it alone leaves nothing to normalise to; when nothing in it can be
    measured by `analysis` (its title), the analysis that fits the files' shape (`fitting`) when only their shape stands
    in the way, else removing the condition. */
export function unreadableProblems(draft: Draft, reasons: ReadonlyMap<string, string>, unfit: ReadonlySet<string> = new Set(), analysis?: string, fitting?: string): MappedProblem[] {
  if (!reasons.size) return [];
  return draft.conditions.flatMap((c) => {
    const bad = c.stacks.filter((s) => reasons.has(s.path));
    if (!bad.length) return [];
    const paths = bad.map((s) => s.path);
    const blanks = c.blanks.length > 0;
    const blankless = blanks && paths.every((p) => blamesBlank(reasons.get(p)!));
    const whole = !blankless && new Set(paths).size === new Set(c.stacks.map((s) => s.path)).size;
    // the analysis of the files' shape is named here and offered once, by Run's notice (`BlockedNotice`), never per condition
    const other = whole && paths.every((p) => isPlanesReason(reasons.get(p)!)) ? fitting : undefined;
    const text = blankless ? blanklessText([...new Set(paths)], reasons) : whole ? wholeText(c.name.trim(), analysis, [...new Set(paths)], reasons, blanks, other) : problemText(paths, reasons, unfit, blanks) + pictureNote(paths, c.stacks.filter((t) => !reasons.has(t.path)).map((t) => t.path));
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
