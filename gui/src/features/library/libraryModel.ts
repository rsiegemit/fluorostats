// Pure helpers of the library browser: ordering, filtering, breadcrumbs, the
// fix for a missing reader and the remembered folder.

import type { Entry, EntryKind } from "@/api/types";
import { basename, fileStem } from "@/lib/format";

const collator = new Intl.Collator(undefined, { sensitivity: "base" });
const TOKEN = /(\d+(?:\.\d+)?)|(\D+)/g;
const tokens = (s: string) => Array.from(s.matchAll(TOKEN), (m) => (m[1] !== undefined ? Number(m[1]) : m[2]!));

/** Natural order with decimals: "ALMA 0.5%" < "ALMA 1%" < "ALMA 1.5%", "dextran 2" <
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

/** Folders (and run folders) first, then everything else; natural order within. */
export function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => {
    const fa = FOLDERISH.includes(a.kind) ? 0 : 1;
    const fb = FOLDERISH.includes(b.kind) ? 0 : 1;
    return fa - fb || naturalCompare(fileStem(a.name), fileStem(b.name)) || naturalCompare(a.name, b.name);
  });
}

/** Entries whose name contains every word of ``query`` (case-insensitive). */
export function filterEntries(entries: Entry[], query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((e) => {
    const name = e.name.toLowerCase();
    return words.every((w) => name.includes(w));
  });
}

/** A blank (no-dye) control, by its file name. */
export const isBlankName = (path: string) => /control|blank|no.?fluo/i.test(basename(path));

/** Stacks open in the viewer; everything else does something else. */
export const isStack = (e: Entry) => e.kind === "volume" || e.kind === "image";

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

const READERS: Record<string, string> = {
  oiffile: "Olympus .oib/.oif",
  czifile: "Zeiss .czi",
  nd2: "Nikon .nd2",
  readlif: "Leica .lif",
};

/** What to tell a biologist when a file's reader package is not installed. */
export function readerHint(pkg: string): string {
  const what = READERS[pkg] ?? "These";
  return `${what} files need the ${pkg} package. Install it with "pip install ${pkg}" in the Python that runs FluoroStats, then restart FluoroStats.`;
}

/** The formats the library recognises, for empty folders. */
export const RECOGNISED_FORMATS =
  "Olympus .oib and .oif, Zeiss .czi, Nikon .nd2, Leica .lif, TIFF and OME-TIFF, NumPy .npy, and PNG, JPEG or BMP images.";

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
