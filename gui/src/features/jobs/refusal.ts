// A run the engine refused, said in the app's words: no command-line options, no full paths,
// and what to do next. Shown in the Runs popover and on the Running screen.

/** The last part of a path, whichever separator it uses. */
const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** Directories written before a name ("/data/A/", "C:\Data\"): a reader needs the file's name, not where it sits. */
const DIRS = /(?:[A-Za-z]:)?(?:[\\/][^\s\\/]+)+[\\/]/g;

/** Known refusals, each with the sentence that replaces it. */
const KNOWN: { re: RegExp; say: (m: RegExpMatchArray) => string }[] = [
  {
    re: /^(.+) is in both (.+) and (.+)$/,
    say: (m) => `${lastPart(m[1]!)} is in two conditions, ${m[2]} and ${m[3]}. Leave one copy out in Experiment.`,
  },
  {
    re: /^(.+) is not one of the files found to measure$/,
    say: (m) => `${lastPart(m[1]!)} is no longer among the stacks in the folder: it was moved, renamed or deleted. Fill the conditions again in Experiment.`,
  },
  {
    re: /^(.+) is not a stack in (.+)$/,
    say: (m) => `${lastPart(m[1]!)} is not a stack in ${lastPart(m[2]!)}: it may be a link to a file in another folder. Copy the file into ${lastPart(m[2]!)}, or leave it out.`,
  },
];

/** `error` as a sentence a user can act on; a message not known keeps its words, with file names for paths. */
export function refusalInWords(error: string): string {
  const text = error
    .trim()
    .replace(/^Error:\s*/, "")
    .replace(/^--conditions .+?\.json:\s*/, "");
  for (const { re, say } of KNOWN) {
    const m = re.exec(text);
    if (m) return say(m);
  }
  return text.replace(DIRS, "");
}
