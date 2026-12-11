// The dataset the window has open (the one its title names), and whether the experiment being set
// up comes from another one.

import { useApp } from "@/app/store";
import { useRoots } from "@/api/hooks";
import { rootOf } from "@/features/library/libraryModel";
import { useDatasetOf, useStacksUnder } from "@/features/jobs/useTreeStacks";
import { browsedElsewhere } from "@/lib/dataset";
import type { Roots } from "@/api/types";
import type { Draft } from "./model";

const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder.replace(/[\\/]+$/, "")}/`) || path.startsWith(`${folder.replace(/[\\/]+$/, "")}\\`);

/** The dataset open now, the one the window's title names: the open stack's dataset (`useDatasetOf`), else the folder
    the library shows, which is also the one open once the library has gone to another dataset (`browsedElsewhere`);
    null when that folder may not be read. The library's folder is a dataset only while it holds stacks
    (`folderHoldsStacks`): a folder of tables is never one. */
export function openDataset(stackDataset: string | null, folderPath: string | null, roots: readonly string[], folderHoldsStacks = true): string | null {
  const browsed = browsedElsewhere(stackDataset, folderPath) && !!rootOf(folderPath, [...roots]) && folderHoldsStacks;
  const open = browsed ? folderPath : (stackDataset ?? (folderHoldsStacks ? folderPath : null));
  return open && rootOf(open, [...roots]) ? open : null;
}

/** Whether the experiment's stacks come from another dataset than the one open now. */
export function fromElsewhere(stacks: readonly string[], open: string | null): boolean {
  return !!open && stacks.length > 0 && !stacks.some((p) => within(p, open));
}

/** A home folder ("/Users/me", "/home/me", "C:\Users\me") or a folder directly in it ("Downloads", "Documents", "Projects"). */
const HOME_OR_CHILD = /^(?:\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:[\\/]Users[\\/][^\\/]+)(?:[\\/][^\\/]+)?[\\/]?$/;

/** Whether `path` is a place that holds datasets rather than one: a library root, the home folder or a folder directly in
    it. Never filled, offered as an experiment, or offered a draft for, on its own. */
export function libraryFolder(path: string, roots: readonly string[]): boolean {
  const trim = (p: string) => p.replace(/[\\/]+$/, "");
  return HOME_OR_CHILD.test(path) || roots.some((r) => trim(r) === trim(path));
}

/** The roots that are libraries of datasets: every root but the folders the user opened as datasets (`granted`, in the
    desktop app) and the dataset open now (`open`: a browser launched on the dataset itself), which are each one dataset. */
export function libraryRoots(roots: Roots | undefined, open: string | null = null): string[] {
  const trim = (p: string) => p.replace(/[\\/]+$/, "");
  const datasets = new Set([...(roots?.granted ?? []), ...(open ? [open] : [])].map(trim));
  return (roots?.roots ?? []).filter((r) => !datasets.has(trim(r)));
}

/** The roots that are libraries of datasets now (`libraryRoots`, the dataset open now aside). */
export function useLibraryRoots(): string[] {
  return libraryRoots(useRoots().data, useOpenDataset());
}

/** `path` when it can be a dataset (`libraryFolder`), else null. */
export const usableDataset = (path: string | null, roots: readonly string[]) => (path && !libraryFolder(path, roots) ? path : null);

/** Where "Fill from a folder…" and the experiment's other folder pickers open: the dataset open now, else the folder of
    the experiment being set up, else the first root; never the previous experiment's dataset while another is open. */
export const fillStart = (open: string | null, experiment: string | null, firstRoot: string | null) => open ?? experiment ?? firstRoot;

/** Every stack path of a draft. */
export const draftPaths = (draft: Draft) => draft.conditions.flatMap((c) => c.stacks.map((st) => st.path));

/** The dataset open now (`openDataset`), from the window's state: the library's folder counts once its listing shows it
    holds stacks (its own, a condition folder's, or folders deeper still). */
export function useOpenDataset(): string | null {
  const stackDataset = useDatasetOf(useApp((st) => st.stackPath));
  const folder = useApp((st) => st.folderPath);
  const asked = stackDataset && !browsedElsewhere(stackDataset, folder) ? null : folder;
  const under = useStacksUnder(asked);
  return openDataset(stackDataset, folder, useRoots().data?.roots ?? [], under.paths.length > 0 || under.deeper);
}
