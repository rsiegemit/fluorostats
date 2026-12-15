// Names cut short to a width so that they stay apart: "Gel 14D middle region 3" in a
// tile holding 14 characters reads "Gel…region 3", not "Gel 14D middle…" like its six
// neighbours. The full name stays the element's tooltip.

/** Whether `head…tail` matches a name of `others` other than the one at `self`. */
const shared = (names: readonly string[], self: number, head: string, tail: string) => names.some((n, i) => i !== self && n.startsWith(head) && n.endsWith(tail));

/** The head of `name` `p` characters long, cut back to its last whole word when it has one. */
function wordHead(name: string, p: number): string {
  const head = name.slice(0, p);
  if (name[p] === " " || p >= name.length) return head.trimEnd();
  const space = head.lastIndexOf(" ");
  return space > 0 ? head.slice(0, space).trimEnd() : head;
}

/** One name of `names` cut to `max` characters with an ellipsis, keeping the shortest tail that tells it from the others. */
function distinct(names: readonly string[], i: number, max: number): string {
  const name = names[i]!;
  for (let s = 0; s <= max - 2; s++) {
    if (shared(names, i, name.slice(0, max - 1 - s), s ? name.slice(-s) : "")) continue;
    // the tail from the start of its word ("…region 3" rather than "…3" when a lone number or
    // letter, the word before it too), when the shorter head still tells the name apart
    const wordFrom = (k: number) => name.length - 1 - name.lastIndexOf(" ", name.length - k - 1);
    const word = s ? wordFrom(s) : 0;
    const longer = word && word <= 2 ? wordFrom(word + 1) : word;
    const fits = (k: number) => k > s && k <= max - 4 && !shared(names, i, name.slice(0, max - 1 - k), name.slice(-k));
    const t = fits(longer) ? longer : fits(word) ? word : s;
    const tail = t ? name.slice(-t).trimStart() : "";
    const whole = wordHead(name, max - 1 - t);
    const head = shared(names, i, whole, tail) ? name.slice(0, max - 1 - t) : whole;
    return `${head}…${tail}`;
  }
  return `${wordHead(name, max - 1)}…`;
}

/** Where a name may be split after a shared start: after a space, "›", "/", "_" or "-". */
const BREAK = /[\s›/_-]/;

/**
 * `names` without the start every one of them shares, cut back to a break so no word is
 * split: "_immuno_14D › Glass 1D", "_immuno_14D › Hollow 1D" → "Glass 1D", "Hollow 1D".
 * Unchanged when there is one name, when nothing is shared, or when a name would be left empty.
 */
export function withoutSharedPrefix(names: readonly string[]): string[] {
  if (names.length < 2) return [...names];
  const first = names[0]!;
  let p = 0;
  while (p < first.length && names.every((n) => n[p] === first[p])) p++;
  // back to the last break inside the shared start, then past the run of breaks there
  while (p > 0 && !BREAK.test(first[p - 1]!)) p--;
  const rests = names.map((n) => n.slice(p).replace(/^[\s›/_-]+/, ""));
  return p > 0 && rests.every(Boolean) ? rests : [...names];
}

/** Each of `names` within `max` characters: whole when it fits, else with a middle ellipsis, no two alike unless the names are. */
export function distinctNames(names: readonly string[], max: number): string[] {
  return names.map((n, i) => (n.length <= max ? n : distinct(names, i, max)));
}

/** The fewest characters a name is cut to: an ellipsis between one character each side. */
const MIN_NAME_CHARS = 3;

/**
 * `names` cut apart (`distinctNames`) to the most characters at which every one `fits` (a measured width), trying from
 * `start` characters down, never below `MIN_NAME_CHARS`: a caption is cut once, by what it draws, not again by its box's own ellipsis.
 */
export function fitNames(names: readonly string[], start: number, fits: (name: string) => boolean): string[] {
  for (let max = Math.max(start, MIN_NAME_CHARS); max > MIN_NAME_CHARS; max--) {
    const out = distinctNames(names, max);
    if (out.every(fits)) return out;
  }
  return distinctNames(names, MIN_NAME_CHARS);
}

/** Characters a name may be cut after or before without splitting a word. */
const WORD_BREAK = /[\s›/_.-]/;
const EDGE_BREAKS = { head: /[\s›/_.-]+$/, tail: /^[\s›/_.-]+/ };

/**
 * `label` within `maxChars` characters with one ellipsis in the middle, cut at word breaks
 * where that keeps at least half of each side: "final_0000_region_12 (3)" at 16 with
 * `keepTail` 4 → "final…12 (3)". The last `keepTail` characters (a count such as " (3)")
 * are always kept whole; a label that fits is returned unchanged.
 */
export function middleTruncate(label: string, maxChars: number, keepTail = 0): string {
  if (label.length <= maxChars) return label;
  const fixed = label.slice(label.length - Math.min(Math.max(keepTail, 0), label.length));
  const body = label.slice(0, label.length - fixed.length);
  const room = maxChars - fixed.length - 1;
  if (room <= 0) return `${label.slice(0, Math.max(0, maxChars - 1))}…`;
  const headLen = Math.ceil((room * 2) / 3);
  const tailLen = room - headLen;
  let head = body.slice(0, headLen);
  let headBreak = -1;
  for (let i = head.length - 1; i > 0 && headBreak < 0; i--) if (WORD_BREAK.test(head[i]!)) headBreak = i;
  if (headBreak >= headLen / 2) head = head.slice(0, headBreak);
  let tail = tailLen > 0 ? body.slice(body.length - tailLen) : "";
  // a tail that starts inside a word drops that part word, however little is left after it (r29 R29-3)
  const inWord = tail !== "" && !WORD_BREAK.test(tail[0]!) && !WORD_BREAK.test(body[body.length - tailLen - 1]!);
  const tailBreak = tail.search(WORD_BREAK);
  if (tailBreak >= 0 && (inWord || tail.length - tailBreak - 1 >= tailLen / 2)) tail = tail.slice(tailBreak + 1);
  return `${head.replace(EDGE_BREAKS.head, "")}…${tail.replace(EDGE_BREAKS.tail, "")}${fixed}`;
}
