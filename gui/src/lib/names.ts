// What a file's or condition's name says, read the same way wherever a name is read: the natural order
// of names, and the words that mark a blank, a control or a label image.

import { basename, fileStem } from "./format";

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

/** Whole words that say a file holds no dye ("blank 2", "Glass no fluoro (3)", "unstained", "no_dye"), in any script:
    a letter or digit never touches the word's start, nor a letter its end. */
const BLANK_WORDS = /(?<![\p{L}\p{N}])(?:blanks?|background|bkgd?|autofluo\p{L}*|unstained|unlabell?ed|dye[\s_-]?free|no[\s_-]?(?:fluo\p{L}*|dyes?|stain\p{L}*|label\p{L}*))(?!\p{L})/iu;

/** The same in scripts that write words without spaces: blank (空白, ブランク), no fluorescence (无荧光, 無蛍光), unstained (未染色). */
const BLANK_WORDS_CJK = /空白|ブランク|无荧光|無螢光|無蛍光|未染色/u;

/** A blank (no-dye) stack, by its file name: only words that say so. "Control" never does (a control group is a condition). */
export const isBlankName = (path: string) => {
  const stem = fileStem(basename(path));
  return BLANK_WORDS.test(stem) || BLANK_WORDS_CJK.test(stem);
};

/** Words that often mean a blank in other languages but name other things too ("blanco" is also white, "leer" also
    to read): such a file is never taken for a blank by its name, only asked about (`looksLikeBlank`, Run's question). */
const MAYBE_BLANK_WORDS = /(?<![\p{L}\p{N}])(?:leer|leeg|vide|vac[ií]o|blanco|bianco|branco|pusty)(?!\p{L})/iu;

/** A file whose name may say blank in another language (`MAYBE_BLANK_WORDS`). */
export const mayBeBlankName = (path: string) => MAYBE_BLANK_WORDS.test(fileStem(basename(path)));

/** "control" or "ctrl" as a whole word of a file's name ("Control 2", "neg ctrl", never "uncontrolled"). */
export const namesControl = (path: string) => /(?<![\p{L}\p{N}])(?:control|ctrl)(?!\p{L})/iu.test(fileStem(basename(path)));

/** A file named just "control" (or "ctrl"): beside a folder's samples, most often its no-dye control, so it is
    offered first as a blank where one is chosen; it is never taken for one without the user's say. */
export const isLoneControl = (path: string) => /^\s*(?:control|ctrl)\s*$/i.test(fileStem(basename(path)));

/** A file that may be a blank: named so, named just "control", or with a word that may say blank in another language. */
export const looksLikeBlank = (path: string) => isBlankName(path) || isLoneControl(path) || mayBeBlankName(path);

/** A file named like a label image or mask ("X 1 mask.tif", "labels_2", "gt"; the server's `ground_truth.LABEL_WORDS`):
    ground truth, never taken for a blank. */
const LABEL_NAME = /(?:^|[^0-9a-z])(?:labels?|masks?|gt|truth|groundtruth|annotations?)(?:[^0-9a-z]|$)/i;
export const isLabelName = (path: string) => LABEL_NAME.test(fileStem(basename(path)));
