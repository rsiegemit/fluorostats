// What files left out of a run are called: one rule, in a module with no imports of its own, so Experiment, the board
// and Methods may all read it.

/** Whether a left-out file's recorded reason says it could not be read or measured: no stack the analysis takes. */
const unusable = (why: string | undefined) => !!why && /^could not be (read|measured)\b/i.test(why.trim());

/** What left-out files are called: `noun` ("stack", "image") when each is one, "file" when any could not be read or measured,
    which is no stack (a damaged or empty file, a single picture under a z-stack analysis) (r14 walk-1 N-3). */
export const leftOutNoun = (paths: readonly string[], why: Readonly<Record<string, string>> = {}, noun = "stack") => (paths.some((p) => unusable(why[p])) ? "file" : noun);
