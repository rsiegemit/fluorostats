// The quantities in a condition's name, with their units, so a dose or time series is ordered by
// what the numbers mean ("4 h" before "1 day", "1 µM" after "10 nM", "-20 °C" first) and a clone
// or batch number ("KO1", "batch 3") is never taken for a dose.

/** What a quantity measures; values of one kind compare once converted, values of two kinds never do. */
export type QuantityKind = "time" | "concentration" | "percent" | "temperature" | "plain";

export interface Quantity {
  /** The value in the kind's base unit: hours, mol/L, percent, °C; the number itself when plain. */
  value: number;
  kind: QuantityKind;
}

/** Units after a number, each to its kind and its factor to the kind's base unit. */
const UNITS: readonly [RegExp, QuantityKind, number][] = [
  [/^(?:s|sec|secs|seconds?)$/i, "time", 1 / 3600],
  [/^(?:min|mins|minutes?)$/i, "time", 1 / 60],
  [/^(?:h|hr|hrs|hours?)$/i, "time", 1],
  [/^(?:d|days?)$/i, "time", 24],
  [/^(?:wk|wks|weeks?)$/i, "time", 168],
  [/^pM$/, "concentration", 1e-12],
  [/^nM$/, "concentration", 1e-9],
  [/^(?:µM|μM|uM)$/, "concentration", 1e-6],
  [/^mM$/, "concentration", 1e-3],
  [/^M$/, "concentration", 1],
  [/^%$/, "percent", 1],
  [/^°?C$/, "temperature", 1],
];

/** Words before a number that make it a time ("Day 3", "week 2"). */
const TIME_WORDS: Record<string, number> = { day: 24, days: 24, week: 168, weeks: 168, hour: 1, hours: 1 };

/** Words before a number that make it a label, not an amount: a clone, line, batch, replicate or sample. */
const LABEL_WORDS = /^(?:clone|line|batch|lot|rep|replicate|well|plate|donor|mouse|animal|patient|sample|field|fov|pos|position|run|exp|experiment|ko|kd|sh|sg|guide|mutant|isolate|strain)$/i;

// a sign only where it cannot be a separator ("-20C", "t=-5"; not the hyphen of "1-2"); an exponent ("1e-3");
// then an optional unit that ends the word ("4C", "10 nM", "37 °C"; not the "C" of "18C1")
const QUANTITY = /([+\-−]?)(\d+(?:[.,]\d+)?(?:e[+\-−]?\d+)?)(\s*(?:°C|%|[µμ]M|[A-Za-z]+))?(?![\p{L}\p{N}])/gu;

// a decimal comma ("0,5 %") reads as a point
const toNumber = (s: string) => Number(s.replace(/−/g, "-").replace(",", "."));

/** The unit's kind and factor, or null for none or one not known (then the number is plain). */
function unitOf(unit: string): [QuantityKind, number] | null {
  const found = UNITS.find(([re]) => re.test(unit));
  return found ? [found[1], found[2]] : null;
}

/** The word right before `at` in `name` and the characters between ("Day 3" → ["Day", " "]). */
function wordBefore(name: string, at: number): [string, string] {
  const m = /(\p{L}+)([\s_=:-]*)$/u.exec(name.slice(0, at));
  return m ? [m[1]!, m[2]!] : ["", ""];
}

/**
 * The quantities in a name, in order. A number glued to a word of two or more letters ("KO1", "Run024") or
 * after a label word ("batch 3", "clone 2") is a label and left out; one glued to a single letter ("c25") is kept.
 */
export function quantitiesIn(name: string): Quantity[] {
  const out: Quantity[] = [];
  for (const m of name.matchAll(QUANTITY)) {
    const at = m.index;
    const [sign, digits, rawUnit = ""] = [m[1]!, m[2]!, m[3]];
    const [word, gap] = wordBefore(name, at + sign.length);
    if (word && ((!gap && word.length > 1) || LABEL_WORDS.test(word))) continue;
    // a hyphen right after a digit or letter separates ("1-2", "G-5"), it is no minus
    const signed = sign && !/[\p{L}\p{N}]$/u.test(name.slice(0, at)) ? sign : "";
    const number = toNumber(`${signed}${digits}`);
    const unit = unitOf(rawUnit.trim());
    const timeWord = TIME_WORDS[word.toLowerCase()];
    const [kind, factor] = unit ?? (timeWord && gap ? ["time" as const, timeWord] : ["plain" as const, 1]);
    out.push({ value: number * factor, kind });
  }
  return out;
}
