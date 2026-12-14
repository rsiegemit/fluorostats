// A stack's dataset beside the engine's rule (`GET /api/dataset`, gui/datasets.py, the one rule for which folder
// is a dataset): the folder the user opened that holds it, and whether the library has gone to another dataset.

import { dirname, within } from "./format";

/** Whether the library has gone to a folder of another dataset than the open stack's (neither holds the other): that
    folder is then the dataset open, as Home opening a dataset's folder makes it. */
export const browsedElsewhere = (stackDataset: string | null, folder: string | null): folder is string =>
  !!stackDataset && !!folder && !within(folder, stackDataset) && !within(stackDataset, folder);

/** The folder the user opened as a dataset that holds `stack` (the newest of `opened`, newest first), else null: it names
    the dataset, whatever sub-folders the stack sits in (a dataset of sets of conditions, say). */
export function openedHolding(stack: string, opened: readonly string[]): string | null {
  return opened.find((o) => within(dirname(stack), o)) ?? null;
}
