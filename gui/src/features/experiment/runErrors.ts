// A run's refusal (the command line's last error) in the app's words: files by name, never an
// option or a whole path, and what to do in Experiment.

import { liveDeadText, listedNames } from "@/features/analyze/errors";
import { basename } from "@/lib/format";

/** "is not among the stacks…": a file the run was told about and did not find. */
const notFound = (path: string) => `${basename(path)} is not among the stacks the run found in its folder. Check it is still there, then run again.`;

/** Known refusals, each with its sentence. The option (and its file) before the colon is the command line's own. */
const KNOWN: [RegExp, (...m: string[]) => string][] = [
  [/--conditions \S+?: (.+) is in both (.+) and (.+?)\.?$/, (file, a, b) => `${basename(file!)} is in two conditions (${a} and ${b}). Leave one copy out in Experiment and run again.`],
  [/--conditions \S+?: (.+) is not one of the files found to measure/, (file) => notFound(file!)],
  [/--leave-out (.+) is not one of the files found in /, (file) => notFound(file!)],
  [/--conditions \S+?: two groups are named (.+?)\.?$/, (name) => `Two conditions are named ${name}: rename one in Experiment and run again.`],
  [/^(.+) is not a stack in (.+?)\.?$/, (file, folder) => `${basename(file!)} is not a stack in ${basename(folder!)}. Set up the experiment again from that folder.`],
];

/** Any other refusal: click's "Invalid value for '--x': " dropped, each path said by its name, a list of names
    ("['DAPI', 'Alexa Fluor 647']") as the names. */
function plain(error: string): string {
  return error
    .replace(/^Invalid value for '[^']*':\s*/, "")
    .replace(/\[((?:\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*,?)+)\]/g, (_, list: string) => listedNames(list).join(", "))
    .replace(/'(\/[^']*)'/g, (_, p: string) => `‘${basename(p)}’`)
    .replace(/(^|\s)(\/[^\s:,;]+)/g, (_, space: string, p: string) => `${space}${basename(p)}`)
    .replace(/--[a-z][a-z-]*\s*/g, "")
    .trim();
}

/** `error` (a job's, after "Error:") as the running view says it. */
export function runErrorWords(error: string): string {
  const text = error.trim();
  for (const [pattern, say] of KNOWN) {
    const m = pattern.exec(text);
    if (m) return say(...m.slice(1));
  }
  // Live/Dead's channel refusals, as the preview says them, with where to choose
  const liveDead = liveDeadText(text);
  if (liveDead) return /[.!?]$/.test(liveDead) ? liveDead : `${liveDead} in the settings, or leave the stack out.`;
  return plain(text);
}

/** One file a run could not measure, as its error lists it ("Day 5/a.oib: <why>"), with the why in the app's words. */
export function failureWords(line: string): string {
  const m = /^\s*([^:\n]+?): (.+)$/s.exec(line);
  return m ? `${m[1]}: ${runErrorWords(m[2]!)}` : runErrorWords(line);
}
