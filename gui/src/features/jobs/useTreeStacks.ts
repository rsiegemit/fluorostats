// The stacks of the dataset in hand, for the palette to find by name: the open stack's
// experiment folder (its grandparent) and each condition folder in it, or the folder the
// library shows. Listings are the library's own (cached) queries.

import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFiles } from "@/api/hooks";
import { useApp } from "@/app/store";
import { folderStacks } from "@/features/library/stackModel";
import { dirname } from "@/lib/format";

/** Condition folders listed at most. */
const FOLDERS = 16;

export function useTreeStacks(): { root: string | null; paths: string[] } {
  const stack = useApp((st) => st.stackPath);
  const folder = useApp((st) => st.folderPath);
  const root = stack ? dirname(dirname(stack)) : folder;
  const top = useFiles(root);
  const subs = (top.data?.entries ?? [])
    .filter((e) => e.kind === "folder")
    .slice(0, FOLDERS)
    .map((e) => e.path);
  const lists = useQueries({ queries: subs.map((p) => ({ queryKey: keys.files(p), queryFn: () => api.files(p) })) });
  const listings = [top.data?.entries ?? [], ...lists.map((q) => q.data?.entries ?? [])];
  return { root, paths: listings.flatMap((entries) => folderStacks(entries).map((e) => e.path)) };
}
