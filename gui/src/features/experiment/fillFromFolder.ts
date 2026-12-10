import { api } from "@/api/client";
import type { Listing } from "@/api/types";
import { conditionsFromFolders, type Filled, NEST_LEVELS, type NestMode } from "./fill";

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

/** List a data folder and the folders under it, then group them into conditions. */
export async function fillFromFolder(path: string, mode: NestMode = "split"): Promise<Filled> {
  const { root, subs, truncated } = await listTree(path);
  return conditionsFromFolders(root, subs, mode, truncated);
}
