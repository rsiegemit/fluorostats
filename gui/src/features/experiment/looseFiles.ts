// The files a fill finds beside its condition folders, in words (r14 ood N5).

import { basename } from "@/lib/format";
import type { Draft } from "./draft";
import { makeStack } from "./model";

/** What became of the files beside the condition folders: a condition of their own (`own`) beside the one folder (`folder`),
    else left out, as they are in none of them. */
export function looseNote(loose: readonly string[], folder: string | null, own: string): string {
  const one = loose.length === 1;
  const what = one ? basename(loose[0]!) : `${loose.length} ${filesNoun(loose)}`;
  if (folder !== null) return `${what} beside the folder ${folder} ${one ? "is" : "are"} a condition of ${one ? "its" : "their"} own, “${own}”.`;
  return `${what} beside the condition folders ${one ? "was" : "were"} left out: ${one ? "it is" : "they are"} in none of them.`;
}

/** "images" for pictures (PNG, JPEG, BMP: one plane each), "stacks" for files that may hold z-stacks, "files" for both. */
function filesNoun(paths: readonly string[]): string {
  const pictures = paths.filter((p) => /\.(png|jpe?g|bmp)$/i.test(p)).length;
  return pictures === paths.length ? "images" : pictures ? "files" : "stacks";
}

/** Why the fill left out a file beside the condition folders, for the run's record. */
const STRAY_WHY = "beside the condition folders, so in no condition";

/** `draft` with the files of the data folder itself (`top`) that no condition holds as a stack or a blank (`looseNote` says
    so) listed as left out with why, from no condition, so the run's record and Methods say it (r37 newlab NL-V). A file
    already listed (a copy, a single picture) keeps its own reason. */
export function withStraysLeftOut(draft: Draft, top: readonly string[]): Draft {
  const held = new Set([...draft.conditions.flatMap((c) => [...c.stacks.map((st) => st.path), ...c.blanks]), ...(draft.leftOut ?? [])]);
  const strays = top.filter((p) => !held.has(p));
  if (!strays.length || !draft.conditions.length) return draft;
  return {
    ...draft,
    leftOut: [...(draft.leftOut ?? []), ...strays],
    leftOutStacks: [...(draft.leftOutStacks ?? []), ...strays.map((p) => ({ stack: makeStack(p), from: null }))],
    leftOutWhy: { ...draft.leftOutWhy, ...Object.fromEntries(strays.map((p) => [p, STRAY_WHY])) },
  };
}
