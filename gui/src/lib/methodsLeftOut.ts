// Methods on the stacks left out of a run before it ran, with why each was.

import { countWord, fileNames } from "./methods";
import { leftOutNoun } from "./leftOutNoun";

/** Stacks the user left out of the experiment before it ran (the job's `left_out`), by name up to three, or "". */
export function leftOutSentence(paths: readonly string[] | undefined, why: Readonly<Record<string, string>> = {}): string {
  const n = paths?.length ?? 0;
  if (!paths || n === 0) return "";
  // each reason the run recorded (`left_out_why`); a stack left out by choice adds none ("left out by you")
  const reasonOf = (p: string) => {
    const r = why[p]?.trim();
    return r && !/^left out\b/i.test(r) ? r : null;
  };
  const counts = new Map<string, number>();
  for (const p of paths) {
    const r = reasonOf(p) ?? BY_CHOICE;
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  const given = [...counts.keys()].filter((r) => r !== BY_CHOICE);
  const reasons = given.length === 0 ? "" : counts.size === 1 ? `: ${given[0]}` : `: ${[...counts].map(([r, k]) => `${k} ${r}`).join("; ")}`;
  const noun = leftOutNoun(paths, why);
  return `${countWord(n)} ${n === 1 ? noun : `${noun}s`}${fileNames(paths)} ${n === 1 ? "was" : "were"} left out of the analysis before it ran${reasons}.`;
}

/** A stack left out with no reason recorded, beside others that have one. */
const BY_CHOICE = "by choice";
