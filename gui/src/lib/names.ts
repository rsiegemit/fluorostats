// What a file's or condition's name says, read the same way wherever a name is read: the natural order
// of names, and the words that mark a blank, a control or a label image.

import { basename, fileStem } from "./format";
import { fromVocabulary } from "./vocabulary";

const collator = new Intl.Collator(undefined, { sensitivity: "base" });
// a decimal comma is a decimal point ("0,5 µM"), an underscore a space, as a run orders names (r15 quant walk S15)
const TOKEN = /(\d+(?:[.,]\d+)?)|(\D+)/g;
const tokens = (s: string) => Array.from(greekLetters(s).matchAll(TOKEN), (m) => (m[1] !== undefined ? Number(m[1].replace(",", ".")) : m[2]!.replace(/_/g, " ")));

// Greek letters spelled out, in the alphabet's order (`natural_order._GREEK`): "Alpha, Beta, Gamma, Delta" is a series, read as
// its letters, as a run orders it (r14 ood L6); a short name in capitals is an abbreviation ("PI", propidium iodide), kept.
const GREEK = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega".split(" ");
const GREEK_WORD = new RegExp(`(?<![\\p{L}])(${GREEK.join("|")})(?![\\p{L}])`, "giu");
const greekLetters = (s: string) => s.replace(GREEK_WORD, (word) => (word.length <= 3 && word === word.toUpperCase() ? word : "αβγδεζηθικλμνξοπρστυφχψω"[GREEK.indexOf(word.toLowerCase())]!));

/** Natural order with decimals: "Gel A 0.5%" < "Gel A 1%" < "Gel A 1.5%", "dextran 2" <
    "dextran 10", case ignored; a name that is the start of another comes first. */
export function naturalCompare(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  for (let i = 0; i < Math.min(ta.length, tb.length); i += 1) {
    const x = ta[i]!;
    const y = tb[i]!;
    const d =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : typeof x === "number"
          ? -1
          : typeof y === "number"
            ? 1
            : collator.compare(x, y);
    if (d) return d;
  }
  return ta.length - tb.length || collator.compare(a, b);
}

// The words that mark a blank are the package's blank_words.json, as the server serves it (`vocabulary.ts`; a lab adds
// its own there), each a whole word: a letter or digit never touches its start, nor a letter its end.
const either = (words: readonly string[]) => `(?:${words.join("|")})`;
const wholeWords = (words: readonly string[], end = "") => new RegExp(`(?<![\\p{L}\\p{N}])${either(words)}(?!\\p{L})${end}`, "iu");

const blankRules = fromVocabulary(({ dyes, blank_words: words }) => {
  // "no", "minus", "without" before what is left out
  const without = `${either(words.without)}[\\s_-]?`;
  const saysBlank = [...words.blank, `${without}${either(words.without_dye)}`];
  // a dye's own name (dyes.json's live and dead dyes, the filter set a dye is named by, and its signal names): "no-FITC", "no TRITC" may be a blank or a stain left out
  const dyeNames = [...dyes.live.dyes, ...dyes.dead.dyes, ...dyes.dead.filter_sets, ...dyes.signal];
  return {
    // whole words that say no dye, never joined by a hyphen to the next word ("Blank-slate gel 3" is only asked about)
    blank: wholeWords(saysBlank, "(?![-'’]\\p{L})"),
    // the same in scripts that write words without spaces (空白, 无荧光, 未染色)
    unspaced: new RegExp(words.blank_unspaced.join("|"), "u"),
    // words that may mean a blank but name other things too ("blanco", "NC"), a blank word joined to another, a dye left out
    maybe: wholeWords([...words.maybe, ...saysBlank, `${without}${either(dyeNames)}`]),
    control: wholeWords(words.control),
    loneControl: new RegExp(`^\\s*${either(words.control)}\\s*$`, "i"),
    notMaterial: new RegExp(`^${either([...words.blank, ...words.without, ...words.without_dye, ...words.control])}$`, "iu"),
  };
});

/** A blank (no-dye) stack, by its file name: only words that say so ("blank 2", "Glass no fluoro (3)", "unstained",
    "no_dye"). "Control" never does (a control group is a condition). */
export const isBlankName = (path: string) => {
  const stem = fileStem(basename(path));
  const { blank, unspaced } = blankRules();
  return blank.test(stem) || unspaced.test(stem);
};

/** A file whose name may say blank: such a file is never taken for a blank by its name, only asked about
    (`looksLikeBlank`, Run's question). */
export const mayBeBlankName = (path: string) => blankRules().maybe.test(fileStem(basename(path)));

/** "control" or "ctrl" as a whole word of a file's name ("Control 2", "neg ctrl", never "uncontrolled"). */
export const namesControl = (path: string) => blankRules().control.test(fileStem(basename(path)));

/** A file named just "control" (or "ctrl"): beside a folder's samples, most often its no-dye control, so it is
    offered first as a blank where one is chosen; it is never taken for one without the user's say. */
export const isLoneControl = (path: string) => blankRules().loneControl.test(fileStem(basename(path)));

/** Whether a word says a name is a blank, a control or what it is without, never what it is made of
    (`blankMatch.materialWords`): one lower-case word of letters, whole. */
export const notMaterial = (word: string) => blankRules().notMaterial.test(word);

/** A file that may be a blank: named so, named just "control", or with a word that may say blank in another language. */
export const looksLikeBlank = (path: string) => isBlankName(path) || isLoneControl(path) || mayBeBlankName(path);

/** A file named like a label image or mask ("X 1 mask.tif", "labels_2", "gt"; the server's `ground_truth.LABEL_WORDS`):
    ground truth, never taken for a blank. */
const LABEL_NAME = /(?:^|[^0-9a-z])(?:labels?|masks?|gt|truth|groundtruth|annotations?)(?:[^0-9a-z]|$)/i;
export const isLabelName = (path: string) => LABEL_NAME.test(fileStem(basename(path)));
