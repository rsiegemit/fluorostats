// Files a folder analysis leaves out of its run (a file the server cannot read, chosen by
// the user), by the folder it reads: the run passes them as --leave-out and records them
// as left out, never as blanks. Leaving out offers an Undo, as on the condition sheet.

import { create } from "zustand";
import { basename } from "@/lib/format";

interface Undo {
  folder: string;
  paths: string[];
  text: string;
}

interface FolderLeaveOut {
  /** The files left out, by the folder the analysis reads. */
  byFolder: Record<string, string[]>;
  undo: Undo | null;
  leaveOut: (folder: string, paths: readonly string[]) => void;
  /** Put the files left out last back, or `paths` of `folder` when given. */
  restore: (folder?: string, paths?: readonly string[]) => void;
  dismiss: () => void;
}

const NONE: readonly string[] = [];

export const useFolderLeaveOut = create<FolderLeaveOut>((set, get) => ({
  byFolder: {},
  undo: null,
  leaveOut: (folder, paths) => {
    const had = get().byFolder[folder] ?? [];
    const added = paths.filter((p) => !had.includes(p));
    if (!added.length) return;
    const text = added.length === 1 ? `${basename(added[0]!)} left out` : `${added.length} files left out`;
    set((s) => ({ byFolder: { ...s.byFolder, [folder]: [...had, ...added] }, undo: { folder, paths: added, text } }));
  },
  restore: (folder, paths) => {
    const back = folder && paths ? { folder, paths: [...paths] } : get().undo;
    if (!back) return;
    set((s) => ({ byFolder: { ...s.byFolder, [back.folder]: (s.byFolder[back.folder] ?? []).filter((p) => !back.paths.includes(p)) }, undo: null }));
  },
  dismiss: () => set({ undo: null }),
}));

/** The files left out of a folder analysis of `folder` (none for no folder). */
export const useFolderLeftOut = (folder: string | null): readonly string[] => useFolderLeaveOut((s) => (folder ? (s.byFolder[folder] ?? NONE) : NONE));
