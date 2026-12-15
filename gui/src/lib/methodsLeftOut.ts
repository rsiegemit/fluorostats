// Methods on the stacks left out of a run before it ran, with why each was, and on the files a
// folder run left out by itself (`left_out_auto`).

import { leftOutNoun } from "./leftOutNoun";
import type { AutoLeftOut, AutoLeftOutWhy } from "./record";
import { countWord, fileNames } from "./format";

/** A stack's reason for being left out, said among the stacks left out (`left`, by file name): "taken by its name for a
    preview of x.oib, which is measured instead" says "measured instead" only of a stack in a condition, so when x.oib is
    left out too it stops at the preview (r31 real-data F2). */
export function reasonAmong(why: string | undefined, left: ReadonlySet<string>): string | undefined {
  const named = / (?:of|as) (.+?)(?: in another format)?, which is measured instead$/.exec(why?.trim() ?? "");
  return named && left.has(named[1]!) ? why!.trim().replace(/, which is measured instead$/, "") : why?.trim();
}

/** Stacks the user left out of the experiment before it ran (the job's `left_out`), by name up to three, or "";
    a name a stack `kept` in the run also has carries its folder (r33 real-data N-1). */
export function leftOutSentence(paths: readonly string[] | undefined, why: Readonly<Record<string, string>> = {}, sample = "stack", kept: readonly string[] = []): string {
  const n = paths?.length ?? 0;
  if (!paths || n === 0) return "";
  // each reason the run recorded (`left_out_why`); a stack left out by choice adds none ("left out by you")
  // a file another was left out for, measured in its place, is said so only when it was not itself left out (r15 quant walk RG1)
  const out = new Set(paths.map((p) => p.split(/[\\/]/).pop()!));
  const reasonOf = (p: string) => {
    const r = reasonAmong(why[p], out);
    return r && !/^left out\b/i.test(r) ? r : null;
  };
  const counts = new Map<string, number>();
  // one colon to a sentence: a reason's own ("could not be measured: a single picture") reads as a comma (r15 quant walk N-L2),
  // a second one ("…, and this analysis measures single 2D images: choose…") as a semicolon, never a comma joining two clauses (r29 real-data N5)
  const reasons = (r: string, k: number) => (k > 1 ? r.replace(/\bby its name\b/, "by their names") : r).replace(/: /, ", ").replace(/: /g, "; ");
  for (const p of paths) {
    const r = reasonOf(p) ?? BY_CHOICE;
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  const given = [...counts.keys()].filter((r) => r !== BY_CHOICE);
  // reasons that hold a ";" of their own are lettered, so that none is read as the boundary between two (r31 real-data F4)
  const items = [...counts].map(([r, k]) => `${k} ${reasons(r, k)}`);
  const lettered = items.some((t) => t.includes(";")) ? items.map((t, i) => `(${String.fromCharCode(97 + i)}) ${t}`) : items;
  const said = given.length === 0 ? "" : counts.size === 1 ? `: ${reasons(given[0]!, n)}` : `: ${lettered.join("; ")}`;
  const noun = leftOutNoun(paths, why, sample); // "images" for an analysis of single 2D images (r15 walk G-2)
  return `${countWord(n)} ${n === 1 ? noun : `${noun}s`}${fileNames(paths, kept)} ${n === 1 ? "was" : "were"} left out of the analysis before it ran${said}.`;
}

/** A stack left out with no reason recorded, beside others that have one. */
const BY_CHOICE = "by choice";

/** Files a folder run left out of its samples, chosen as blanks before the run, or "". */
export function blanksLeftOutSentence(paths: readonly string[]): string {
  if (paths.length === 0) return "";
  const n = paths.length;
  return `${countWord(n)} ${n === 1 ? "file" : "files"}${fileNames(paths)} ${n === 1 ? "was" : "were"} chosen as ${n === 1 ? "a blank" : "blanks"} (no-dye control) and left out of the samples.`;
}

/** Files a folder run left out of its samples as label images or masks (ground truth), or "". */
export function labelsLeftOutSentence(paths: readonly string[]): string {
  if (paths.length === 0) return "";
  const n = paths.length;
  return `${countWord(n)} ${n === 1 ? "file" : "files"}${fileNames(paths)} named as ${n === 1 ? "a label image or mask" : "label images or masks"} ${n === 1 ? "was" : "were"} left out of the samples.`;
}

/** What a folder run says of the files it left out for each reason of its own: their noun (one, many), then what became of them. */
const AUTO_LEFT_OUT: Record<AutoLeftOutWhy, { noun: [string, string]; rest: (one: boolean) => string }> = {
  empty: { noun: ["file", "files"], rest: (one) => `of 0 bytes, with nothing to read, ${one ? "was" : "were"} left out` },
  copy: {
    noun: ["picture", "pictures"],
    rest: (one) => `saved again under the same name in another format ${one ? "was" : "were"} left out, so that each picture was measured once, from one copy (a raw or lossless file before a JPEG)`,
  },
  preview: { noun: ["picture", "pictures"], rest: (one) => `beside a raw stack ${one ? "was" : "were"} left out as ${one ? "its preview" : "previews"}, never as samples` },
  earlier_output: { noun: ["file", "files"], rest: (one) => `in an earlier run's output folder ${one ? "was" : "were"} left out` },
  picture: { noun: ["picture", "pictures"], rest: (one) => `of a single plane, not a z-stack, ${one ? "was" : "were"} left out` },
};

/** The files a folder run left out by itself (`left_out_auto`), one sentence per reason (r14 corr M-D, H-B). */
export function autoLeftOutSentences(left: readonly AutoLeftOut[]): string[] {
  return (Object.keys(AUTO_LEFT_OUT) as AutoLeftOutWhy[]).flatMap((why) => {
    const paths = left.filter((e) => e.why === why).map((e) => e.file);
    if (!paths.length) return [];
    const { noun, rest } = AUTO_LEFT_OUT[why];
    const one = paths.length === 1;
    return [`${countWord(paths.length)} ${one ? noun[0] : noun[1]}${fileNames(paths)} ${rest(one)}.`];
  });
}
