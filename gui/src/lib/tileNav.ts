/** Where a tile sits on screen: its left edge and its top. */
export interface TileBox {
  left: number;
  top: number;
}

/** The keys that move between a condition's tiles (the arrows by one tile or one row, Home and End to its ends). */
export const TILE_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

/**
 * The tile a key moves to from tile `from` of a wrapped row of tiles, in the order they are drawn: ← and → by one,
 * ↑ and ↓ to the tile of the row above or below that is nearest across, Home and End to the first and last. The ends
 * stay where they are (Tab leaves the group; nothing wraps round).
 */
export function tileAfter(boxes: readonly TileBox[], from: number, key: string): number {
  const last = boxes.length - 1;
  if (key === "Home") return 0;
  if (key === "End") return last;
  if (key === "ArrowLeft") return Math.max(0, from - 1);
  if (key === "ArrowRight") return Math.min(last, from + 1);
  const here = boxes[from];
  if (!here || (key !== "ArrowUp" && key !== "ArrowDown")) return from;
  const rows = [...new Set(boxes.map((b) => b.top))].sort((a, b) => a - b);
  const row = rows[rows.indexOf(here.top) + (key === "ArrowUp" ? -1 : 1)];
  if (row === undefined) return from;
  const across = (i: number) => Math.abs(boxes[i]!.left - here.left);
  const inRow = boxes.flatMap((b, i) => (b.top === row ? [i] : []));
  return inRow.reduce((best, i) => (across(i) < across(best) ? i : best));
}
