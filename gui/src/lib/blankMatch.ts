// Which blanks (no-dye controls) go with which stacks: first by the material their names share
// ("Lab Gel no fluo" with "Lab Gel Dextran deep (1)", "2 no fluoro 30" with "2_3 deep"), then by
// how they were imaged (the same field, about as many slices).

import { basename, fileStem } from "./format";
import { notMaterial } from "./names";

/**
 * The words of a name that can name its material: its words of letters (the words that say
 * "blank" aside) and a leading number standing alone ("2 no fluoro 30", "2_3 deep": "#2"),
 * never a replicate number in the middle or at the end ("(5)", "1_2").
 */
export function materialWords(name: string): string[] {
  const lower = name.toLocaleLowerCase().trim();
  // words of letters in any script ("gélatine", "明胶"); a single Latin letter says nothing, a single ideograph may
  const words = lower.split(/[^\p{L}]+/u).filter((w) => (w.length > 1 || /\P{Script=Latin}/u.test(w)) && !notMaterial(w));
  const lead = /^(\d+)(?:[\s_-]|$)/.exec(lower)?.[1];
  return lead ? [`#${lead}`, ...words] : words;
}

/** A file's name without its folder and extension ("/a/Lab Gel no fluo.oib" → "Lab Gel no fluo"). */
export const nameOf = (path: string) => fileStem(basename(path));

/** Whether the blank at `blank` shares a material word with `name` (a stack's or a condition's name). */
export function namesMaterialOf(blank: string, name: string): boolean {
  const words = new Set(materialWords(name));
  return materialWords(nameOf(blank)).some((w) => words.has(w));
}

/** The blanks whose names share a material with any of `names`; all of `blanks` when none does. */
export function blanksNamedFor(names: readonly string[], blanks: readonly string[]): string[] {
  const named = blanks.filter((b) => names.some((n) => namesMaterialOf(b, n)));
  return named.length ? named : [...blanks];
}

/** How a stack or a blank was imaged: its slices and its (Y, X) field. */
export interface Imaging {
  slices: number;
  yx: readonly [number, number];
}

const field = (i: Imaging) => `${i.yx[0]} × ${i.yx[1]}`;

/** "30 slices of 1024 × 1024". */
export const imagingWords = (i: Imaging) => `${i.slices} ${i.slices === 1 ? "slice" : "slices"} of ${field(i)}`;

/** Slice counts a few apart (100 and 101, 105) are the same protocol. */
export const nearSlices =(a: number, b: number) => Math.abs(a - b) <= Math.max(2, Math.round(0.1 * Math.max(a, b)));

/** Whether a blank was imaged like a stack: the same field, about as many slices. */
export const imagedLike = (blank: Imaging, stack: Imaging) => field(blank) === field(stack) && nearSlices(blank.slices, stack.slices);

/** How most of `stacks` were imaged: the commonest field, with the middle slice count of the stacks of that field; null for none. */
export function usualImaging(stacks: readonly Imaging[]): Imaging | null {
  const byField = new Map<string, Imaging[]>();
  for (const st of stacks) byField.set(field(st), [...(byField.get(field(st)) ?? []), st]);
  const top = [...byField.values()].sort((a, b) => b.length - a.length)[0];
  if (!top) return null;
  const slices = top.map((s) => s.slices).sort((a, b) => a - b);
  return { slices: slices[Math.floor(slices.length / 2)]!, yx: top[0]!.yx };
}

/**
 * Of several blanks, those imaged like most of the stacks they go with (`usualImaging`), when some
 * are and some are not; otherwise null, and all are kept (a blank of another field or depth still
 * gives a level per slice, and the run says so).
 */
export function blanksImagedLike<T extends Imaging>(stacks: readonly Imaging[], blanks: readonly T[]): T[] | null {
  const usual = usualImaging(stacks);
  if (!usual || blanks.length < 2) return null;
  const like = blanks.filter((b) => imagedLike(b, usual));
  return like.length && like.length < blanks.length ? like : null;
}

/**
 * Of several blanks, those that reach as deep as the deepest of `stacks` (a few slices short counts, `nearSlices`), or,
 * when none does, the deepest; null when that sets none aside (every blank reaches, one blank, no stack read). Only a
 * blank's level per slice is subtracted, so its field does not matter, while blanks of different depths are averaged
 * over the shortest one's: a blank that covers the deepest stack covers the shallower ones too.
 */
export function blanksReaching<T extends Imaging>(stacks: readonly Imaging[], blanks: readonly T[]): T[] | null {
  if (!stacks.length || blanks.length < 2) return null;
  const target = Math.min(Math.max(...stacks.map((s) => s.slices)), Math.max(...blanks.map((b) => b.slices)));
  const reach = blanks.filter((b) => b.slices >= target || nearSlices(b.slices, target));
  return reach.length < blanks.length ? reach : null;
}

/**
 * The blanks a condition's stacks take among its `blankPaths`, from what was read of each file (`imaging`): the one choice
 * a fill (`keepBlanksImagedLike`) and Explore (`sharedBlanks`) both make, so they cannot differ. The blanks that reach its
 * deepest stack, else those imaged like most of its stacks (`deep`: by depth); null when none is set aside (one blank, every
 * blank alike) or a file is not read (the condition is left as it is).
 */
export function chooseBlanks(
  stackPaths: readonly string[],
  blankPaths: readonly string[],
  imaging: ReadonlyMap<string, Imaging>,
): { kept: (Imaging & { path: string })[]; deep: boolean } | null {
  const stacks = stackPaths.map((p) => imaging.get(p));
  if (stacks.some((st) => !st) || blankPaths.some((p) => !imaging.has(p))) return null;
  const read = blankPaths.map((path) => ({ ...imaging.get(path)!, path }));
  const deep = blanksReaching(stacks as Imaging[], read);
  const kept = deep ?? blanksImagedLike(stacks as Imaging[], read);
  return kept ? { kept, deep: deep !== null } : null;
}

/** Whether `blanks` were not all imaged alike (slices and field). Blanks alike lose none to `chooseBlanks`, whatever the
    stacks, so only others need the stacks read; unlike a pairwise "near" test from the first blank, it does not depend on order. */
export const differentlyImaged = (blanks: readonly Imaging[]): boolean => blanks.some((b) => b.slices !== blanks[0]!.slices || field(b) !== field(blanks[0]!));

/** The order to offer `blanks` in for the stack at `stack`: the ones naming its material first, then those of its field, then by slice count nearest its own. */
export function rankBlanks<T extends { path: string; imaging: Imaging | null }>(stack: string, imaging: Imaging | null, blanks: readonly T[]): T[] {
  const score = (b: T): [number, number, number] => {
    const named = namesMaterialOf(b.path, nameOf(stack)) ? 0 : 1;
    if (!imaging || !b.imaging) return [named, 1, 0];
    return [named, field(b.imaging) === field(imaging) ? 0 : 1, Math.abs(b.imaging.slices - imaging.slices)];
  };
  const scored = blanks.map((b, i) => ({ b, i, s: score(b) }));
  scored.sort((x, y) => x.s[0] - y.s[0] || x.s[1] - y.s[1] || x.s[2] - y.s[2] || x.i - y.i);
  return scored.map((x) => x.b);
}
