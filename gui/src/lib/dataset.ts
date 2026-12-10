// Which folder is a stack's dataset: the folder of condition folders it sits in, unless that
// would be a library root (a Downloads folder full of other datasets) or the stack's own
// folder is a flat dataset with its conditions in the file names.

import { splitsByName } from "@/features/experiment/fill";
import { dirname } from "./format";

const trimmed = (p: string) => (p.length > 1 ? p.replace(/[\\/]+$/, "") : p);
const within = (path: string, root: string) => {
  const base = trimmed(root);
  return trimmed(path) === base || path.startsWith(base.endsWith("/") ? base : `${base}/`);
};

/** The dataset folder of `stack`, given the library roots and the stacks beside it (null while unknown). */
export function datasetOf(stack: string, roots: readonly string[], siblings: readonly string[] | null): string {
  const parent = dirname(stack);
  const grand = dirname(parent);
  if (grand === parent || dirname(grand) === grand) return parent;
  const isRoot = roots.some((r) => trimmed(r) === trimmed(grand));
  const outside = roots.length > 0 && !roots.some((r) => within(grand, r));
  return isRoot || outside || (siblings && splitsByName(siblings)) ? parent : grand;
}
