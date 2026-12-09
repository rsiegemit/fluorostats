// Stacks side by side: how the panes are laid out, and which plane each shows
// when the shared depth runs past a shorter stack. Pure functions.

import { basename, dirname, fileStem } from "@/lib/format";

/** Columns and rows of the compare grid: two or three in a row, four as two by two. */
export function compareGrid(n: number): { columns: number; rows: number } {
  return n === 4 ? { columns: 2, rows: 2 } : { columns: Math.max(1, n), rows: 1 };
}

/** The plane a stack of `length` planes shows at the shared plane `index`: its last one past its end. */
export const planeOf = (index: number, length: number) => Math.max(0, Math.min(index, length - 1));

/** "dextran 2", with its folder ("dextran 2, Gel B") when it is not in the open stack's folder. */
export function paneName(path: string, open: string): string {
  const stem = fileStem(basename(path));
  return dirname(path) === dirname(open) ? stem : `${stem}, ${basename(dirname(path))}`;
}

/** The folders the compared stacks come from, each once, in order: the line under the title. */
export const compareFolders = (paths: readonly string[]) => [...new Set(paths.map((p) => basename(dirname(p))))].join(", ");
