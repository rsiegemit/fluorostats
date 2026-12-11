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
