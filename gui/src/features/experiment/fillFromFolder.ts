import { api } from "@/api/client";
import type { Listing } from "@/api/types";
import { type Imaging, imagedLike } from "@/lib/blankMatch";
import { conditionsFromFolders, type Filled, keepBlanksImagedLike, NEST_LEVELS, type NestMode } from "./fill";

/** The most folders one fill lists: a dataset is small, but a fill can be counted on any folder being browsed. */
export const MAX_LISTINGS = 200;

/** A folder and the folders under it, `NEST_LEVELS` deep, never a network volume (it is read only when opened);
    `truncated` when a level deeper, or a folder past `MAX_LISTINGS`, was not read. */
export async function listTree(path: string): Promise<{ root: Listing; subs: Listing[]; truncated: boolean }> {
  const root = await api.files(path);
  const subs: Listing[] = [];
  let truncated = false;
  let level = [root];
  for (let depth = 1; depth <= NEST_LEVELS + 1 && level.length; depth += 1) {
    const folders = level.flatMap((l) => l.entries.filter((e) => e.kind === "folder" && !e.network));
    if (depth > NEST_LEVELS || subs.length + folders.length > MAX_LISTINGS) {
      truncated = folders.length > 0;
      break;
    }
    level = await Promise.all(folders.map((f) => api.files(f.path)));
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

/**
 * List a data folder and the folders under it, then group them into conditions. A condition
 * given blanks imaged in more than one way keeps those imaged like its stacks
 * (`keepBlanksImagedLike`): the blanks are read first, and the stacks only when they differ.
 */
export async function fillFromFolder(path: string, mode: NestMode = "split", usesBlanks = true): Promise<Filled> {
  const { root, subs, truncated } = await listTree(path);
  const filled = conditionsFromFolders(root, subs, mode, truncated, usesBlanks);
  const several = filled.draft.conditions.filter((c) => c.blanks.length > 1);
  if (!several.length) return filled;
  const blanks = await imagingOf([...new Set(several.flatMap((c) => c.blanks))]);
  const mixed = several.filter((c) => {
    const [first, ...rest] = c.blanks.map((b) => blanks.get(b));
    return first && rest.some((im) => im && !imagedLike(im, first));
  });
  if (!mixed.length) return filled;
  const stacks = await imagingOf([...new Set(mixed.flatMap((c) => c.stacks.map((st) => st.path)))]);
  return keepBlanksImagedLike(filled, new Map([...blanks, ...stacks]));
}
