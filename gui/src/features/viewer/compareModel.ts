// Stacks side by side: how the panes are laid out, and which plane each shows
// when the shared depth runs past a shorter stack. Pure functions.

import { basename, dirname, fileStem } from "@/lib/format";
import { naturalCompare } from "@/features/library/libraryModel";

/**
 * Columns and rows of the compare grid. With the room and the image's width / height
 * known, the arrangement that draws each pane largest (least black bar round it): four
 * square stacks in a wide window go in a row, four wide ones two by two. Before the room is
 * measured, two or three in a row and four as two by two.
 */
export function compareGrid(n: number, room?: { width: number; height: number } | null, aspect?: number): { columns: number; rows: number } {
  const fallback = n === 4 ? { columns: 2, rows: 2 } : { columns: Math.max(1, n), rows: 1 };
  if (!room || !aspect || room.width <= 0 || room.height <= 0) return fallback;
  const scaleOf = (columns: number) => {
    const rows = Math.ceil(n / columns);
    return Math.min(room.width / columns / aspect, room.height / rows);
  };
  let columns = 1;
  for (let c = 2; c <= n; c += 1) if (scaleOf(c) > scaleOf(columns)) columns = c;
  return { columns, rows: Math.ceil(n / columns) };
}

/**
 * How wide the grid of panes is drawn in `room`: each pane as wide as its image at the
 * pane's height (under its `labelH` name row), with the 1 px hairlines between them, so
 * no black bars stand beside the images; never wider than the room. Null before it is measured.
 */
export function compareWidth(room: { width: number; height: number } | null | undefined, grid: { columns: number; rows: number }, aspect: number, labelH: number): number | null {
  if (!room) return null;
  const image = Math.max(0, room.height / grid.rows - labelH) * aspect;
  return Math.min(room.width, grid.columns * image + (grid.columns - 1));
}

/** The compared stacks in the rail's order (folder, then name, naturally), whichever was opened first. */
export const railOrder = (paths: readonly string[]): string[] =>
  [...paths].sort((a, b) => naturalCompare(dirname(a), dirname(b)) || naturalCompare(fileStem(basename(a)), fileStem(basename(b))));

/** The plane a stack of `length` planes shows at the shared plane `index`: its last one past its end. */
export const planeOf = (index: number, length: number) => Math.max(0, Math.min(index, length - 1));

/** "dextran 2", with its folder ("dextran 2, Gel B") when it is not in the open stack's folder. */
export function paneName(path: string, open: string): string {
  const stem = fileStem(basename(path));
  return dirname(path) === dirname(open) ? stem : `${stem}, ${basename(dirname(path))}`;
}

/** The folders the compared stacks come from, each once, in order: the line under the title. */
export const compareFolders = (paths: readonly string[]) => [...new Set(paths.map((p) => basename(dirname(p))))].join(", ");
