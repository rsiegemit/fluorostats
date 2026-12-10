// How a dot chart's condition names, counts and mean values fit their columns: on one
// line when they can, else wrapped to two, else angled; a name that still does not fit
// ends in an ellipsis (its full text is its tooltip). Pure arithmetic on an estimate of
// the text's width, so the board and the exported figure lay out the same way.

/** A character's mean width, in ems of its text, for the UI and figure faces (digits and lower case). */
export const CHAR_EM = 0.58;
/** The longest name an angled label shows before its ellipsis. */
const ANGLED_CHARS = 26;
/** How far an angled name leans, in degrees. */
export const ANGLE = 40;

export type NameMode = "flat" | "wrap" | "angled";

export interface NameLayout {
  mode: NameMode;
  /** Each condition's name as drawn: one or two lines (one when angled). */
  lines: string[][];
  /** Whether any name had to end in an ellipsis. */
  cut: boolean;
  /** The room the names take below their first line, in ems of the name text. */
  depth: number;
}

/** `text`'s estimated width in px, at `px` px. */
export const width = (text: string, px: number) => text.length * CHAR_EM * px;

/** `text` cut to `chars` characters, the last an ellipsis. */
const ellipsis = (text: string, chars: number) => (text.length > chars ? `${text.slice(0, Math.max(1, chars - 1)).trimEnd()}…` : text);

/** `name` on at most two lines of `chars` characters, broken between words; the rest ends in an ellipsis. */
function wrap(name: string, chars: number): string[] {
  const words = name.split(/\s+/).filter(Boolean);
  let first = "";
  while (words.length && `${first} ${words[0]}`.trim().length <= chars) first = `${first} ${words.shift()}`.trim();
  if (!first) return [ellipsis(name, chars)];
  const rest = words.join(" ");
  return rest ? [first, ellipsis(rest, chars)] : [first];
}

/**
 * How the names of conditions whose columns are `band` px wide are drawn, in text of `px`
 * px: flat when each fits on a line; wrapped to two lines when each fits that way and a
 * column holds five characters or more; else angled, the longest cut short.
 */
export function nameLayout(names: readonly string[], band: number, px: number): NameLayout {
  const room = Math.max(0, band - 0.8 * px);
  if (names.every((n) => width(n, px) <= room)) return { mode: "flat", lines: names.map((n) => [n]), cut: false, depth: 0 };
  const chars = Math.floor(room / (CHAR_EM * px));
  if (chars >= 5) {
    const lines = names.map((n) => wrap(n, chars));
    const cut = lines.some((l, i) => l.join(" ") !== names[i]);
    // a cut word in a wrapped name reads worse than an angled whole name
    if (!cut || chars >= 10) return { mode: "wrap", lines, cut, depth: Math.max(...lines.map((l) => l.length)) - 1 };
  }
  const lines = names.map((n) => [ellipsis(n, ANGLED_CHARS)]);
  const longest = Math.max(...lines.map((l) => l[0]!.length));
  return { mode: "angled", lines, cut: lines.some((l, i) => l[0] !== names[i]), depth: longest * CHAR_EM * Math.sin((ANGLE * Math.PI) / 180) };
}

/**
 * A count line short enough for a narrow column: "4 of 5 samples" → "n = 4/5", "3 samples" →
 * "n = 3"; with `bare` (every column but the first, whose "n =" names the row), just "4/5" or
 * "3" when even that would run into the next column's.
 */
export function shortCount(line: string, band: number, px: number, bare = false): string {
  if (width(line, px) <= band) return line;
  const m = /^(\d+) of (\d+) \w+$/.exec(line) ?? /^(\d+) \w+$/.exec(line);
  if (!m) return line;
  const n = m[2] ? `${m[1]}/${m[2]}` : m[1]!;
  return bare && width(`n = ${n}`, px) > band ? n : `n = ${n}`;
}

/** A label's box, in px. */
export interface LabelBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Which labels to draw, left to right: each that would touch none already drawn (a dropped value is still in its dots' names and the table). */
export function unclashed(boxes: readonly (LabelBox | null)[], gap = 2): boolean[] {
  const kept: LabelBox[] = [];
  return boxes.map((b) => {
    if (!b || kept.some((k) => b.x0 < k.x1 + gap && k.x0 < b.x1 + gap && b.y0 < k.y1 && k.y0 < b.y1)) return false;
    kept.push(b);
    return true;
  });
}

/** Where a mean's value goes: beside its bar when the column has room on the right, else above the bar. */
export function meanPlace(text: string, band: number, px: number, barHalf: number): "beside" | "above" {
  return width(text, px) + barHalf + 6 <= band * 0.55 ? "beside" : "above";
}

/** A dot's centre, in the chart's px. */
export interface DotAt {
  x: number;
  y: number;
}

/**
 * How far up (px, ≥ 0) a label's box must move to clear every dot of radius `r`: past the topmost dot it
 * would cover, again until none is under it, so a mean's value is never written through a sample.
 */
export function liftClear(box: LabelBox, dots: readonly DotAt[], r: number, gap = 1): number {
  let lift = 0;
  for (let pass = 0; pass <= dots.length; pass++) {
    const [y0, y1] = [box.y0 - lift, box.y1 - lift];
    const under = dots.filter((d) => d.x + r > box.x0 && d.x - r < box.x1 && d.y + r > y0 - gap && d.y - r < y1 + gap);
    if (under.length === 0) return lift;
    lift = box.y1 - (Math.min(...under.map((d) => d.y)) - r - gap);
  }
  return lift;
}

/** Whether a figure of these names at this column width has to angle or cut them: the figure sheet suggests a wider figure. */
export const crowded = (names: readonly string[], band: number, px: number) => {
  const l = nameLayout(names, band, px);
  return l.mode === "angled" || l.cut;
};
