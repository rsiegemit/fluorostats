// The quantities in a condition's name, with their units, so a dose or time series is ordered by
// what the numbers mean ("4 h" before "1 day", "1 µM" after "10 nM", "-20 °C" first) and a clone
// or batch number ("KO1", "batch 3") is never taken for a dose.

import unitTable from "../../../src/fluorostats/units.json";

/** What a quantity measures; values of one kind compare once converted, values of two kinds never do. */
export type QuantityKind = "time" | "concentration" | "mass_concentration" | "fold" | "percent" | "temperature" | "ordinal" | "plain";

export interface Quantity {
  /** The value in the kind's base unit: hours, mol/L, g/L, fold, percent, °C; a ranking word's rank; the number itself when plain. */
  value: number;
  kind: QuantityKind;
}

const KINDS = ["time", "concentration", "mass_concentration", "fold", "percent", "temperature"] as const satisfies readonly QuantityKind[];

/**
 * Units after a number, each spelling to its kind and its factor to the kind's base unit: one table with the
 * command line's natural_order.py (`units.json`), so both order a series alike. A kind that keeps case ("M",
 * molar, is no "m") is looked up as written, any other lower-cased (marked "~").
 */
const UNITS = new Map<string, [QuantityKind, number]>(
  KINDS.flatMap((kind) => {
    const { case: keeps, units } = unitTable[kind];
    return Object.entries(units).map(([spelling, factor]): [string, [QuantityKind, number]] => [keeps ? spelling : `~${spelling.toLowerCase()}`, [kind, factor]]);
  }),
);

/** Words before a number that make it a time ("Day 3", "week 2"), each its size in hours (`units.json` time.leading). */
const TIME_WORDS: Record<string, number> = Object.fromEntries(unitTable.time.leading.map((w) => [w, (unitTable.time.units as Record<string, number>)[w]!]));

/** Words that rank a condition, each to its rank (`units.json` ordinal). */
const ORDINAL = new Map(unitTable.ordinal.ranks.flatMap((words, rank) => words.map((w) => [w, rank] as const)));
const ORDINAL_WORD = new RegExp(`(?<![\\p{L}\\p{N}])(${[...ORDINAL.keys()].join("|")})(?![\\p{L}\\p{N}])`, "giu");

/** A whole word of `words`, ignoring case. */
const wholeWord = (words: readonly string[]) => new RegExp(`^(?:${words.join("|")})$`, "i");

/** Words before a bare number that make it an amount: time ("t=24"), dose, concentration, pH, temperature, passage (`units.json` words). */
const QUANTITY_WORDS = wholeWord(unitTable.words.quantity);

/** Words before a number that make it a label, not an amount: a clone, line, batch, replicate or sample (`units.json` words). */
const LABEL_WORDS = wholeWord(unitTable.words.label);

// a sign only where it cannot be a separator ("-20C", "t=-5"; not the hyphen of "1-2"); an exponent ("1e-3");
// then an optional unit that ends the word ("4C", "10 nM", "37 °C"; not the "C" of "18C1")
const QUANTITY = /([+\-−]?)(\d+(?:[.,]\d+)?(?:e[+\-−]?\d+)?)(\s*(?:°C|%|×|[A-Za-zµμ]+\/[A-Za-zµμ]+|[µμ]M|[A-Za-z]+))?(?![\p{L}\p{N}])/gu;

/** A decimal digit of any script as its value: Unicode keeps each script's digits 0–9 in one contiguous run (and
    runs of several sets back to back start each at 0), so the digits before it in its run, modulo 10, are its value. */
function digitValue(ch: string): number {
  let cp = ch.codePointAt(0)!;
  let back = 0;
  while (/\p{Nd}/u.test(String.fromCodePoint(cp - 1))) {
    cp -= 1;
    back += 1;
  }
  return back % 10;
}

/** `name` with every decimal digit in ASCII: "٤ س" (Arabic-Indic) → "4 س", "１０ nM" → "10 nM". */
export const asciiDigits = (name: string) => name.replace(/\p{Nd}/gu, (d) => (d >= "0" && d <= "9" ? d : String(digitValue(d))));

// a decimal comma ("0,5 %") reads as a point
const toNumber = (s: string) => Number(s.replace(/−/g, "-").replace(",", "."));

/** The unit's kind and factor, or null for none or one not known (then the number is plain). */
function unitOf(unit: string): [QuantityKind, number] | null {
  return UNITS.get(unit) ?? UNITS.get(`~${unit.toLowerCase()}`) ?? null;
}

/** The word right before `at` in `name` and the characters between ("Day 3" → ["Day", " "]). */
function wordBefore(name: string, at: number): [string, string] {
  const m = /(\p{L}+)([\s_=:-]*)$/u.exec(name.slice(0, at));
  return m ? [m[1]!, m[2]!] : ["", ""];
}

/**
 * The quantities in a name, in order. A number glued to a word of two or more letters ("KO1", "Run024") or
 * after a label word ("batch 3", "clone 2") is a label and left out; one glued to a single letter ("c25") is kept.
 * A zero-padded number ("P001") is an identifier too. Digits of any script count ("٤ h" is 4 hours, "１０ nM" 10 nM).
 */
export function quantitiesIn(raw: string): Quantity[] {
  const name = asciiDigits(raw);
  // a ranking word ("Low" < "Medium" < "High": units.json ordinal) is a quantity of its own kind
  const out: [number, Quantity][] = Array.from(name.matchAll(ORDINAL_WORD), (m) => [m.index, { value: ORDINAL.get(m[1]!.toLowerCase())!, kind: "ordinal" }]);
  for (const m of name.matchAll(QUANTITY)) {
    const at = m.index;
    const [sign, digits, rawUnit = ""] = [m[1]!, m[2]!, m[3]];
    const [word, gap] = wordBefore(name, at + sign.length);
    if (word && ((!gap && word.length > 1) || LABEL_WORDS.test(word))) continue;
    // a zero-padded number is an identifier ("P001", "Run 007"), not an amount
    if (/^0\d/.test(digits)) continue;
    // a hyphen right after a digit or letter separates ("1-2", "G-5"), it is no minus
    const signed = sign && !/[\p{L}\p{N}]$/u.test(name.slice(0, at)) ? sign : "";
    const number = toNumber(`${signed}${digits}`);
    const unit = unitOf(rawUnit.trim());
    const timeWord = TIME_WORDS[word.toLowerCase()];
    const [kind, factor] = unit ?? (timeWord && gap ? ["time" as const, timeWord] : ["plain" as const, 1]);
    // a bare whole number after a word is an index of a label ("Cond 3", "Gel B 2") unless the word names a quantity
    // ("pH 7", "t=24"); one with decimals is an amount ("Agar 0.5", "Agar 1.0"): no label is numbered 0.5
    if (kind === "plain" && word && gap && !QUANTITY_WORDS.test(word) && !/[.,]/.test(digits)) continue;
    out.push([at, { value: number * factor, kind }]);
  }
  return out.sort((a, b) => a[0] - b[0]).map(([, q]) => q);
}
