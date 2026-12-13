// Pure helpers of the library browser: ordering, filtering, breadcrumbs, the
// fix for a missing reader and the remembered folder.

import type { Entry, EntryKind, FileFormat, Imaging } from "@/api/types";
import { fmtDate } from "@/lib/dates";
import { basename, fileStem } from "@/lib/format";
import { APP_NAME } from "@/lib/appName";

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

const FOLDERISH: EntryKind[] = ["folder", "run"];

/** Where an entry sorts: folders (and run folders) first, then tables (the figures beside them are drawn from them), then everything else. */
const rank = (e: Entry) => (FOLDERISH.includes(e.kind) ? 0 : isTableName(e.name) ? 1 : 2);

/** Folders first, then tables, then everything else; natural order within. */
export function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => rank(a) - rank(b) || naturalCompare(fileStem(a.name), fileStem(b.name)) || naturalCompare(a.name, b.name));
}

/** Entries whose name contains every word of ``query`` (case-insensitive). */
/** Whether the library lists a file by default: folders, stacks, images, runs and experiments,
    and tables (CSV, TSV) where they are a run's or the folder holds tables and no stacks (`tablesShown`); other files (a downloads folder's PDFs,
    movies, and CSVs that are not FluoroStats tables, such as exported credentials) only on request. */
export const isWorkFile = (e: Entry, tablesShown: boolean) => e.kind !== "other" || (tablesShown && isTableName(e.name));

/** A table FluoroStats reads (`table_io`): comma- or tab-separated text. */
export const isTableName = (name: string) => /\.(csv|tsv)$/i.test(name);

/** A plain-text note beside tables (a README, findings): it never hides them. */
const isNoteName = (name: string) => /\.(txt|md|markdown|rtf)$/i.test(name);

/** A figure saved as a vector file beside its tables (SVG, EPS): it never hides them either. A PDF may be any download, so it still does. */
const isFigureName = (name: string) => /\.(svg|eps)$/i.test(name);

/** Whether a folder's tables are listed by default: a run's, or a folder of results (tables, with only figures, sub-folders
    (pictures or SVG/EPS), sub-folders and notes beside them: no 3D stack, and no other kind of file, as a downloads folder's archives and installers). */
export const showsTables = (entries: readonly Entry[], inRun: boolean) =>
  inRun || (entries.some((e) => isTableName(e.name)) && entries.every((e) => e.kind !== "volume" && (e.kind !== "other" || isTableName(e.name) || isNoteName(e.name) || isFigureName(e.name))));

export function filterEntries(entries: Entry[], query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((e) => {
    const name = e.name.toLowerCase();
    return words.every((w) => name.includes(w));
  });
}

/** The one way a folder that cannot be read is named, wherever a listing is shown. */
export const FOLDER_UNLISTED = "This folder could not be listed";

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

/** Stacks open in the viewer; everything else does something else. */
export const isStack = (e: Entry) => e.kind === "volume" || e.kind === "image";

/** The one rule every count and stack list follows: a stack or image, never a preview snapshot beside a raw stack nor a label image or mask (as the analyses read a folder, `cli_paths.find_samples`). Such a file still opens. */
export const countsAsStack = (e: Entry) => isStack(e) && !e.derived && !e.labels;

/** The stacks a folder's count leaves out as derived (`derived_from`: a picture saved again under a stack's name, or
    an image named after a stack, taken for its preview), each with why, in words a left-out list can show ("named as
    sample 1.tif in another format, which is measured instead"), never "a copy", whose pixels may differ. */
export function leftOutCopies(entries: readonly Entry[]): { path: string; why: string }[] {
  return entries
    .filter((e) => isStack(e) && e.derived)
    .map((e) => {
      const from = e.derived_from ?? entries.find((o) => o !== e && isStack(o) && !o.derived && fileStem(o.name) === fileStem(e.name))?.name;
      const why = !from ? "taken for a preview of a stack beside it" : fileStem(from) === fileStem(e.name) ? `named as ${from} in another format` : `taken by its name for a preview of ${from}`;
      return { path: e.path, why: `${why}, which is measured instead` };
    });
}

/** A folder of tables to read (results exported elsewhere): a table, and no stack or folder to open instead. */
export const holdsTablesOnly = (entries: readonly Entry[]) => entries.some((e) => isTableName(e.name)) && !entries.some((e) => isStack(e) || e.kind === "folder");

/** "2 ch · 41 Z · 3 Mar 2026": a stack row's channels, planes (and time points), from its header, and its file's date
    (`modified`, seconds; 0 when the listing gave none). Only the date until the header is read. */
export function stackFacts(imaging: Imaging | null, modified: number): string {
  const [c, z] = imaging?.shape ?? [];
  const t = imaging?.time_points ?? 1;
  const facts = [...(c ? [`${c} ch`] : []), ...(z && z > 1 ? [`${z} Z`] : []), ...(imaging && t > 1 ? [`${t} T`] : []), ...(modified ? [fmtDate(new Date(modified * 1000))] : [])];
  return facts.join(" · ");
}

/** Characters a name keeps at its end when cut: its extension and what tells it from its neighbours ("…n_A.csv"). */
const NAME_END = 7;

/** The most a name keeps at its end to reach the start of a word. */
const NAME_END_MAX = 16;

/** A long name as two parts, the first to be cut short, the second kept whole: [name, ""] when short enough. The end
    keeps as many whole words as fit in `NAME_END_MAX` characters ("…deep2 (1).oib", never "…(1).oib" between names
    that differ in that word), the start at least `NAME_END`; a name of one long word keeps its last `NAME_END`. */
export function nameEnds(name: string): [string, string] {
  if (name.length <= 2 * NAME_END) return [name, ""];
  const starts = [...name.matchAll(/[\s_\-.]+/g)].map((m) => m.index + m[0].length);
  const at = starts.find((i) => i >= NAME_END && name.length - i <= NAME_END_MAX && name.length - i >= NAME_END) ?? name.length - NAME_END;
  return [name.slice(0, at), name.slice(at)];
}

export interface Crumb {
  name: string;
  path: string;
}

const SEP = /[\\/]+/;

/** The trail from ``root`` down to ``path``; the root shows by its own name. */
export function breadcrumbs(path: string, root: string): Crumb[] {
  const clean = (p: string) => p.replace(/[\\/]+$/, "");
  const r = clean(root);
  const p = clean(path);
  const rootName = r.split(SEP).pop() || r || "/";
  if (!p.startsWith(r)) return [{ name: p.split(SEP).pop() || p, path: p }];
  const rest = p.slice(r.length).split(SEP).filter(Boolean);
  const out: Crumb[] = [{ name: rootName, path: r }];
  let acc = r;
  for (const part of rest) {
    acc = `${acc}/${part}`;
    out.push({ name: part, path: acc });
  }
  return out;
}

/** The root that holds ``path`` (the longest match), or null. */
export function rootOf(path: string, roots: string[]): string | null {
  const hits = roots.filter((r) => path === r || path.startsWith(r.replace(/[\\/]+$/, "") + "/"));
  return hits.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** What to tell a biologist when a file's reader package is not installed: the entry's
    format and missing package, and the install command `/api/formats` gives for it. */
export function readerHint(entry: Pick<Entry, "format" | "reader_missing">, formats?: readonly FileFormat[]): string {
  const pkg = entry.reader_missing ?? "";
  const install = formats?.find((f) => f.reader === pkg)?.install;
  const how = install ? `Install it with "${install}"` : "Install it";
  return `${entry.format ?? "These"} files need the ${pkg} package. ${how} in the Python that runs ${APP_NAME}, then restart ${APP_NAME}.`;
}

/** The file types FluoroStats reads (`/api/formats`), for empty folders: ".tif, .tiff, … or .lif files." */
export function formatsText(formats?: readonly FileFormat[]): string {
  const extensions = formats?.flatMap((f) => f.extensions) ?? [];
  if (!extensions.length) return "the microscope and image formats it supports.";
  return `${extensions.slice(0, -1).join(", ")} or ${extensions[extensions.length - 1]} files.`;
}

const FOLDER_KEY = "fluorostats.library.folder";

/** The folder last browsed this session, or null when storage is unavailable. */
export function recallFolder(storage: Pick<Storage, "getItem"> | null = safeSession()): string | null {
  try {
    return storage?.getItem(FOLDER_KEY) ?? null;
  } catch {
    return null;
  }
}

export function rememberFolder(path: string, storage: Pick<Storage, "setItem"> | null = safeSession()): void {
  try {
    storage?.setItem(FOLDER_KEY, path);
  } catch {
    /* private mode or blocked storage: the library simply starts at the root */
  }
}

function safeSession(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** The drag type a stack row carries, read by drop targets elsewhere. */
export const DRAG_TYPE = "application/x-fluorostats-path";
