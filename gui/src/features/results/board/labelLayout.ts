// How a dot chart's condition names and counts fit their columns: on one line when they
// can, else wrapped to two, else angled; a name that still does not fit ends in an
// ellipsis (its full text is its tooltip). Angled names leave no room for a count under
// each: the counts are then said once, in a line under the names (countCaption). Pure
// arithmetic on an estimate of the text's width, so the board and the exported figure
// lay out the same way. Where each mean's value goes is meanLabels.

import { distinctNames, withoutSharedPrefix } from "@/lib/distinctNames";
import { listNames } from "./conditionNames";

/** Above this many conditions a dot chart turns on its side (JournalRows): names on rows read whole, never angled. */
export const MOST_COLUMNS = 8;

/**
 * On screen, the widest a condition's column grows (px), as a graphing app keeps a column's
 * pitch: two conditions in a wide panel stand side by side, not a window apart. Wide enough
 * that two conditions fill a board column at 1280 and 1680 px (r10 aesthetic 11, cells A-d);
 * a chart that needs less sits at the panel's left, its own width.
 */
export const MOST_PITCH = 240;

/** A character's mean width, in ems of its text, for the UI and figure faces (digits and lower case). */
export const CHAR_EM = 0.58;
/** The longest name an angled label shows before its ellipsis. */
const ANGLED_CHARS = 26;
/** The share of a cut name kept from its end. */
const TAIL_SHARE = 0.4;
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

const width = (text: string, px: number) => text.length * CHAR_EM * px;

/** The whole words of `text` from its start (or its `end`) that fit in `chars` characters; "" when the first does not. */
function wholeWords(text: string, chars: number, end = false): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (end) words.reverse();
  const kept: string[] = [];
  for (const w of words) {
    if ([...kept, w].join(" ").length > chars) break;
    kept.push(w);
  }
  return (end ? kept.reverse() : kept).join(" ");
}

/**
 * `text` cut to `chars` characters with an ellipsis in its middle, keeping its start and its end: two long names that
 * differ only at their ends ("…, day 7", "…, day 14") still read apart. Cut between words, never inside one ("Primary
 * human…vehicle", never "pas…th vehicle": r13 aes A12), unless whole words would keep less than a third of the room (one
 * very long word): that is cut in its middle as it is.
 */
export function ellipsis(text: string, chars: number): string {
  if (text.length <= chars) return text;
  const keep = Math.max(1, chars - 1);
  // most of the room for the start, which a reader scans first; the rest for the end that tells names apart
  const tail = wholeWords(text, Math.floor(keep * TAIL_SHARE), true);
  const head = wholeWords(text, keep - tail.length);
  if (head && head.length + tail.length >= keep / 3) return `${head}…${tail}`;
  const chop = Math.floor(keep * TAIL_SHARE);
  return `${text.slice(0, keep - chop).trimEnd()}…${chop ? text.slice(-chop).trimStart() : ""}`;
}

/**
 * Sibling names (a chart's conditions, a folder's stacks) each within `chars` characters:
 * whole when every one fits; else without the start they all share ("_immuno_14D › "),
 * then cut in the middle (`ellipsis`); two that would still read alike keep instead the
 * shortest tail that tells them apart (`distinctNames`).
 */
export function shortNames(names: readonly string[], chars: number): string[] {
  if (names.every((n) => n.length <= chars)) return [...names];
  const rests = withoutSharedPrefix(names);
  const cut = rests.map((n) => ellipsis(n, chars));
  const apart = distinctNames(rests, chars);
  return cut.map((c, i) => (cut.some((o, j) => j !== i && o === c && rests[j] !== rests[i]) ? apart[i]! : c));
}

/** `name` on at most two lines of `chars` characters, broken between words; the rest cut in its middle (`ellipsis`). */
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
 * column holds five characters or more; else angled, the longest cut short. Each column's
 * `counts` lines (text of `countPx` px) must fit its column too, else the names are angled
 * and the counts said once beneath them.
 */
export function nameLayout(names: readonly string[], band: number, px: number, counts: readonly (readonly string[])[] = [], countPx = px): NameLayout {
  const room = Math.max(0, band - 0.8 * px);
  const countsFit = counts.every((lines) => lines.every((l) => width(l, countPx) <= band));
  if (countsFit && names.every((n) => width(n, px) <= room)) return { mode: "flat", lines: names.map((n) => [n]), cut: false, depth: 0 };
  const chars = Math.floor(room / (CHAR_EM * px));
  const wrapped = countsFit && chars >= 5 ? names.map((n) => wrap(n, chars)) : null;
  const wrapCut = !wrapped || wrapped.some((l, i) => l.join(" ") !== names[i]);
  // names that would be cut and share a long start are drawn without it, as the results list and the cards say them, so
  // each keeps what tells it apart ("vehicle", never "Treatment with compound XYZ-1234…" beside "…A": r15 ood N20)
  const rests = wrapCut ? listNames(names) : names;
  if (rests.some((r, i) => r !== names[i])) return { ...nameLayout(rests, band, px, counts, countPx), cut: true };
  // a cut word in a wrapped name reads worse than an angled whole name
  if (wrapped && (!wrapCut || chars >= 10)) return { mode: "wrap", lines: wrapped, cut: wrapCut, depth: Math.max(...wrapped.map((l) => l.length)) - 1 };
  const lines = shortNames(names, ANGLED_CHARS).map((n) => [n]);
  const longest = Math.max(...lines.map((l) => l[0]!.length));
  return { mode: "angled", lines, cut: lines.some((l, i) => l[0] !== names[i]), depth: longest * CHAR_EM * Math.sin((ANGLE * Math.PI) / 180) };
}

export interface CountOf {
  n: number;
  nPrimary: number;
  nAux: number;
  short?: number;
  censoredAbove?: number;
  noVolume?: number;
}

/**
 * Every condition's count in one line, in the words a column's count uses, for a chart
 * whose names are angled: "2 samples in each condition", or "1 to 3 samples per condition,
 * 2 no value, +1 extra"; values beyond the depths sampled are counted apart from the missing ones
 * ("13 beyond the stack, 3 no accepted fit"). Each name's tooltip has its own count. Without its `head`
 * (rows that each say their count), only the rest: "13 beyond the stack", or "" when there is none.
 */
export function countCaption(groups: readonly CountOf[], why = "no value", head = true): string {
  const ns = groups.map((g) => g.n);
  const [lo, hi] = [Math.min(...ns), Math.max(...ns)];
  const lackingOf = (g: CountOf) => Math.max(0, g.nPrimary - g.n);
  // a value beyond the depths sampled is censored, not missing, and is said apart from the samples with no value
  const censored = groups.reduce((a, g) => a + Math.min(lackingOf(g), g.censoredAbove ?? 0), 0);
  const empty = groups.reduce((a, g) => a + Math.min(lackingOf(g) - Math.min(lackingOf(g), g.censoredAbove ?? 0), g.noVolume ?? 0), 0);
  const lacking = groups.reduce((a, g) => a + lackingOf(g), 0) - censored - empty;
  const extra = groups.reduce((a, g) => a + g.nAux, 0);
  const short = groups.reduce((a, g) => a + (g.short ?? 0), 0);
  const samples = (n: number) => (n === 1 ? "sample" : "samples");
  // without its head, only what each row's own count leaves out (its rows say how many samples each has)
  // one condition has its count alone: no "each" of one (r15 Live/Dead R15-10)
  const counted = !head ? "" : groups.length === 1 ? `${lo} ${samples(lo)}` : lo === hi ? `${lo} ${samples(lo)} in each condition` : `${lo}–${hi} samples per condition`;
  // one short line, its parts apart as the board's other lines keep them (r10 aesthetic 31)
  return [counted, censored ? `${censored} beyond the stack` : "", empty ? `${empty} no usable volume` : "", lacking ? `${lacking} ${why}` : "", extra ? `+${extra} extra` : "", short ? `${short} extra stop short` : ""].filter(Boolean).join(" · ");
}
