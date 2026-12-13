// A condition's tile captions: each stack's name cut to the px its tile draws, apart from its neighbours'.

import { distinctNames, fitNames } from "@/lib/distinctNames";
import { textMeasurer } from "@/lib/textFit";
import { withoutSharedWords } from "./naming";

/** The room a caption has: its px and the font it is drawn in (null before the tiles are laid out). */
type Room = { width: number; font: string } | null;

/** About as many characters of a caption as a tile shows: on its 96 px tile, and on the 56 px tile of a short window. */
const TILE_CHARS = 14;
const COMPACT_TILE_CHARS = 6;

/** Whether every one of `names` fits the caption's px whole (`room`, measured as drawn); by `TILE_CHARS` before layout. */
function wholeFit(names: readonly string[], room: Room): boolean {
  const ctx = room ? textMeasurer() : null;
  if (!room || !ctx) return names.every((n) => n.length <= TILE_CHARS);
  ctx.font = room.font;
  return names.every((n) => ctx.measureText(n).width <= room.width);
}

/** The tiles' captions, cut by the px each draws so none is cut again by its box's ellipsis (long, unicode and numeric
    names). A compact tile drops the words every stack of the row shares first; a full tile keeps whole names that fit,
    else drops them too, so a cut keeps what tells the names apart ("deep", "(1)") rather than the start they all share
    ("Dext…deep", "Dextra…(1)") (r14 paper L18). */
export function tileCaptions(own: readonly string[], room: Room, compact: boolean): string[] {
  const shortened = compact || !wholeFit(own, room) ? withoutSharedEnd(withoutSharedWords(own)) : own;
  return fittedCaptions(shortened, room, compact ? COMPACT_TILE_CHARS : TILE_CHARS);
}

/** `names` without the last words every one of them ends with (a nested layout's "replicate 1 2024-01-15 field_01" …
    "field_01"), when what is left still tells them apart: a cut then keeps the replicate and the date, never "1…" on
    two tiles (r15 ood L12). */
function withoutSharedEnd(names: readonly string[]): string[] {
  const words = names.map((n) => n.split(" "));
  const last = (w: readonly string[], k: number) => w[w.length - 1 - k];
  let k = 0;
  while (names.length > 1 && words.every((w) => w.length > k + 1 && last(w, k) === last(words[0]!, k))) k++;
  const rest = words.map((w) => w.slice(0, w.length - k).join(" "));
  return k && new Set(rest).size === new Set(names).size ? rest : [...names];
}
/** Characters beyond the width's average-character estimate the first fit tries: a name of narrow letters holds a few more. */
const CAPTION_SLACK = 2;

/** `names` cut to the px the caption has (`room`), measured as drawn; by `chars` characters before it is laid out. */
function fittedCaptions(names: readonly string[], room: Room, chars: number): string[] {
  const ctx = room ? textMeasurer() : null;
  if (!room || !ctx) return distinctNames(names, chars);
  ctx.font = room.font;
  const fits = (s: string) => ctx.measureText(s).width <= room.width;
  // from about as many characters as the width holds, so only a few lengths are tried
  const sample = "abcdefghijklmnopqrstuvwxyz 0123456789_";
  const start = Math.min(Math.max(0, ...names.map((n) => n.length)), Math.ceil(room.width / (ctx.measureText(sample).width / sample.length)) + CAPTION_SLACK);
  return fitNames(names, start, fits);
}
