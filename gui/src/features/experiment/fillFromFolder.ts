import { api } from "@/api/client";
import type { Entry, Listing } from "@/api/types";
import { differentlyImaged, type Imaging } from "@/lib/blankMatch";
import { conditionsFromFolders, controlQuestion, type Filled, keepBlanksImagedLike, NEST_LEVELS, type NestMode } from "./fill";
import { conditionsFromSheet, readSheet, type SheetReading, sheetsIn } from "./sampleSheet";
import { basename, dirname } from "@/lib/format";

/** The most folders one fill lists: a dataset is small, but a fill can be counted on any folder being browsed. */
const MAX_LISTINGS = 200;

/** A folder export of the planes of several stacks (`Entry.stacks`) is a folder of stacks, as a condition folder is: its entry
    is listed as a folder, which holds the folder itself as its one input, the run reading each of its stacks. */
const holdsStacks = (e: Entry) => e.kind === "volume" && (e.stacks ?? 1) > 1;
const asFolders = (l: Listing): Listing => ({ ...l, entries: l.entries.map((e) => (holdsStacks(e) ? { ...e, kind: "folder" } : e)) });
const open = (f: Entry): Promise<Listing> =>
  (f.stacks ?? 1) > 1 ? Promise.resolve({ path: f.path, parent: dirname(f.path), entries: [{ ...f, kind: "volume", stacks: 1 }] }) : api.files(f.path).then(asFolders);

/** A folder and the folders under it, `NEST_LEVELS` deep, never a network volume (it is read only when opened);
    `truncated` when a level deeper, or a folder past `MAX_LISTINGS`, was not read. `stopWhen`, asked before each level is
    read: whether what is read already answers the question asked of the tree (the levels below are then not read). */
export async function listTree(path: string, stopWhen?: (tree: { root: Listing; subs: readonly Listing[] }) => boolean): Promise<{ root: Listing; subs: Listing[]; truncated: boolean }> {
  const root = asFolders(await api.files(path));
  const subs: Listing[] = [];
  let truncated = false;
  let level = [root];
  for (let depth = 1; depth <= NEST_LEVELS + 1 && level.length; depth += 1) {
    const folders = level.flatMap((l) => l.entries.filter((e) => e.kind === "folder" && !e.network));
    if (depth > NEST_LEVELS || subs.length + folders.length > MAX_LISTINGS || stopWhen?.({ root, subs })) {
      truncated = folders.length > 0;
      break;
    }
    level = await Promise.all(folders.map(open));
    subs.push(...level);
  }
  return { root, subs, truncated };
}

/** How each file was imaged, from the server's metadata; a file it cannot read is left out. */
async function imagingOf(paths: readonly string[]): Promise<Map<string, Imaging>> {
  const read = await Promise.all(
    paths.map((p) =>
      api.meta(p).then(
        (m): [string, Imaging][] => [[p, { slices: m.shape[1], yx: [m.shape[2], m.shape[3]] }]],
        (): [string, Imaging][] => [],
      ),
    ),
  );
  return new Map(read.flat());
}

/** The first sample sheet in the folder that names the conditions of its stacks (`readSheet`), with those stacks; null when none does or none can be read. */
async function sheetFor(root: Listing, subs: readonly Listing[]): Promise<{ name: string; stacks: string[]; reading: SheetReading } | null> {
  const stacks = [root, ...subs].flatMap((l) => l.entries.filter((e) => e.kind === "volume" && !e.labels && !e.derived && !e.plane_of).map((e) => e.path));
  for (const path of sheetsIn(root)) {
    const table = await api.table(path, 0).catch(() => null);
    const reading = table ? readSheet(table, stacks) : null;
    if (reading) return { name: basename(path), stacks, reading };
  }
  return null;
}

/**
 * List a data folder and the folders under it, then group them into conditions; with `mode` "sheet", as the folder's sample sheet names them. A condition
 * given blanks imaged in more than one way keeps those imaged like its stacks
 * (`keepBlanksImagedLike`): the blanks are read first, and the stacks only when they differ. With `images`, for an analysis
 * of single-plane pictures (2D coverage), pictures (PNG, JPEG) count as stacks too, never a preview saved beside a raw file.
 */
export async function fillFromFolder(path: string, mode: NestMode = "auto", usesBlanks = true, images = false, blankTakers: readonly string[] = []): Promise<Filled> {
  const once = await fillOnce(path, mode, usesBlanks, images, blankTakers);
  // no z-stack anywhere, yet single pictures (PNG, JPEG, BMP): filled as the images they are, for a 2D analysis (`pictures`)
  const asPictures = !images && !once.draft.conditions.length ? await fillOnce(path, mode, usesBlanks, true, blankTakers) : null;
  const filled = asPictures?.draft.conditions.length ? { ...asPictures, pictures: true } : once;
  // no condition says it is the control: the fill asks, never picks one
  const ask = controlQuestion(filled.draft);
  return ask ? { ...filled, notes: [...filled.notes, ask] } : filled;
}

/** A listing whose pictures are read as stacks (`images`), as a 2D analysis reads them; a picture saved from one beside it
    (`derived`) is read as one too, so the fill lists it as a left-out copy with why (`withCopiesLeftOut`), never in silence. */
export const withPictures = (l: Listing): Listing => ({ ...l, entries: l.entries.map((e) => (e.kind === "image" ? { ...e, kind: "volume" } : e)) });

async function fillOnce(path: string, mode: NestMode, usesBlanks: boolean, images: boolean, blankTakers: readonly string[]): Promise<Filled> {
  const listed = await listTree(path);
  const { root, subs, truncated } = images ? { ...listed, root: withPictures(listed.root), subs: listed.subs.map(withPictures) } : listed;
  const sheet = await sheetFor(root, subs);
  const folders = subs.some((l) => l.entries.some((e) => e.kind === "volume"));
  // a sheet that names every stack's condition is the experiment's own word: the fill follows it unless told otherwise
  const whole = !!sheet && sheet.stacks.every((p) => sheet.reading.conditions.has(p));
  if (sheet && (mode === "sheet" || (mode === "auto" && whole))) return { ...conditionsFromSheet(root.path, sheet.stacks, sheet.reading, sheet.name, usesBlanks), folders };
  const fromFolders = { ...conditionsFromFolders(root, subs, mode === "sheet" ? "auto" : mode, truncated, usesBlanks, blankTakers), folders };
  // a sample sheet that names the stacks' conditions is offered beside what the folders made
  const filled = sheet ? { ...fromFolders, sheet: sheet.name, notes: [...fromFolders.notes, `${sheet.name} names a condition for each stack.`] } : fromFolders;
  const several = filled.draft.conditions.filter((c) => c.blanks.length > 1);
  if (!several.length) return filled;
  const blanks = await imagingOf([...new Set(several.flatMap((c) => c.blanks))]);
  const mixed = several.filter((c) => differentlyImaged(c.blanks.flatMap((b) => blanks.get(b) ?? [])));
  if (!mixed.length) return filled;
  const stacks = await imagingOf([...new Set(mixed.flatMap((c) => c.stacks.map((st) => st.path)))]);
  return keepBlanksImagedLike(filled, new Map([...blanks, ...stacks]));
}
