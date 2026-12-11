// Where each mean's value is written on the journal dot chart, so that no value sits on a
// dot, on a mean bar or on another value: beside its bar when the column has room, else
// just above or below it, else stepped clear of its own dots; when nowhere near the bar is
// clear the value is left out (the chart's label and the dot tooltip still say it). Pure
// arithmetic on an estimate of the text's box, so the board and the exported figure agree.

/** A dot's radius on the chart, and the room kept clear around every mark (px). */
export const DOT_R = 4.6;
const GAP = 1;
/** A digit's width and a line's half height, in ems of the value text (generous: a box never under-reaches the glyphs). */
const DIGIT_EM = 0.62;
const HALF_EM = 0.8;
/** How far a value may step away from its bar before it is left out, in ems; a value that must be written (`first`) steps further before it would sit on a dot. */
const REACH_EM = 3;
const MUST_REACH_EM = 8;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface MeanColumn {
  /** The column's centre, its mean bar's half width and the mean's height (px; null: no mean). */
  cx: number;
  half: number;
  y: number | null;
  /** The value as written (null: drawn without its value). */
  text: string | null;
  /** The column's dots, where they are drawn. */
  dots: readonly { x: number; y: number }[];
}

export type MeanAt = "right" | "left" | "above" | "below";

export interface MeanLabel {
  at: MeanAt;
  /** The text's anchor point: `x` per `anchor`, `y` its middle (drawn with dy 0.32em). */
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
}

/** The box a value's text takes at `p`, in text of `px` px. */
export function labelBox(p: MeanLabel, text: string, px: number): Box {
  const w = text.length * DIGIT_EM * px;
  const left = p.anchor === "start" ? p.x : p.anchor === "end" ? p.x - w : p.x - w / 2;
  return { left, right: left + w, top: p.y - HALF_EM * px, bottom: p.y + HALF_EM * px };
}

const meets = (a: Box, b: Box) => a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;
const inside = (a: Box, b: Box) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;

/** The places tried for a column's value, nearest its bar first: beside it, past its dots, then stepping up and down to `reach` ems. */
function candidates(c: MeanColumn & { y: number }, px: number, reach = REACH_EM): MeanLabel[] {
  const clear = 2 + HALF_EM * px; // a value's middle just off the bar
  // right of the column's widest dot: a value beside its bar that would sit on a spread dot moves past it (r10 extrusion L14)
  const past = Math.max(c.cx + c.half, ...c.dots.map((d) => d.x + DOT_R)) + 4;
  const out: MeanLabel[] = [
    { at: "right", x: c.cx + c.half + 4, y: c.y, anchor: "start" },
    { at: "right", x: past, y: c.y, anchor: "start" },
    { at: "above", x: c.cx, y: c.y - clear, anchor: "middle" },
    { at: "below", x: c.cx, y: c.y + clear, anchor: "middle" },
    { at: "left", x: c.cx - c.half - 4, y: c.y, anchor: "end" },
  ];
  for (let step = 2; step <= reach * px; step += 2) {
    out.push({ at: "above", x: c.cx, y: c.y - clear - step, anchor: "middle" }, { at: "below", x: c.cx, y: c.y + clear + step, anchor: "middle" });
  }
  return out;
}

/**
 * Each column's value placed clear of every dot, every mean bar and the values placed
 * before it, inside `bounds`; null where no place near its bar is clear. The `first`
 * columns (the highest and lowest means the panel's lead names) choose first, and are
 * always written: with no clear place they take the nearest that keeps clear of the other
 * values, over a dot if it must.
 */
export function placeMeans(cols: readonly MeanColumn[], px: number, bounds: Box, first: readonly number[] = []): (MeanLabel | null)[] {
  const marks: Box[] = cols.flatMap((c) => [
    ...(c.y === null ? [] : [{ left: c.cx - c.half, right: c.cx + c.half, top: c.y - 1, bottom: c.y + 1 }]),
    ...c.dots.map((d) => ({ left: d.x - DOT_R, right: d.x + DOT_R, top: d.y - DOT_R, bottom: d.y + DOT_R })),
  ]);
  const placed: Box[] = [];
  const out: (MeanLabel | null)[] = cols.map(() => null);
  const place = (i: number, must: boolean) => {
    const { y, text, ...c } = cols[i]!;
    if (y === null || text === null) return;
    const tried = candidates({ ...c, y, text }, px, must ? MUST_REACH_EM : REACH_EM).map((p) => ({ p, box: labelBox(p, text, px) }));
    const ok = (b: Box, dots: boolean) => inside(b, bounds) && !placed.some((m) => meets(b, m)) && (!dots || !marks.some((m) => meets(b, m)));
    const hit = tried.find((t) => ok(t.box, true)) ?? (must ? tried.find((t) => ok(t.box, false)) : undefined);
    if (!hit) return;
    placed.push(hit.box);
    out[i] = hit.p;
  };
  const firsts = [...new Set(first)].filter((i) => i >= 0 && i < cols.length);
  firsts.forEach((i) => place(i, true));
  cols.forEach((_, i) => !firsts.includes(i) && place(i, false));
  return out;
}
