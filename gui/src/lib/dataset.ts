// Which folder is a stack's dataset: the folder of condition folders it sits in, unless that
// would be a library root (a Downloads folder full of other datasets) or the stack's own
// folder is a flat dataset with its conditions in the file names.

import { splitsByName } from "@/features/experiment/fill";
import { dirname } from "./format";

const trimmed = (p: string) => (p.length > 1 ? p.replace(/[\\/]+$/, "") : p);
/** Whether `path` is `root` or inside it. */
export const within = (path: string, root: string) => {
  const base = trimmed(root);
  return trimmed(path) === base || path.startsWith(base.endsWith("/") ? base : `${base}/`);
};

/** Whether the library has gone to a folder of another dataset than the open stack's (neither holds the other): that
    folder is then the dataset open, as Home opening a dataset's folder makes it. */
export const browsedElsewhere = (stackDataset: string | null, folder: string | null): folder is string =>
  !!stackDataset && !!folder && !within(folder, stackDataset) && !within(stackDataset, folder);

/** The folder the user opened as a dataset that holds `stack` (the newest of `opened`, newest first), else null: it names
    the dataset, whatever sub-folders the stack sits in (a dataset of sets of conditions, say). */
export function openedHolding(stack: string, opened: readonly string[]): string | null {
  return opened.find((o) => within(dirname(stack), o)) ?? null;
}

/** The dataset folder of `stack`, given the library roots, the stacks beside it (null while unknown), and the roots the
    user chose as datasets (`granted`: the folder opened is the dataset, never a library of them). */
export function datasetOf(stack: string, roots: readonly string[], siblings: readonly string[] | null, granted: readonly string[] = []): string {
  const parent = dirname(stack);
  const grand = dirname(parent);
  if (grand === parent || dirname(grand) === grand) return parent;
  const isRoot = roots.some((r) => trimmed(r) === trimmed(grand)) && !granted.some((g) => trimmed(g) === trimmed(grand));
  const outside = roots.length > 0 && !roots.some((r) => within(grand, r));
  return isRoot || outside || (siblings && splitsByName(siblings)) ? parent : grand;
}
