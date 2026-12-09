import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFiles } from "@/api/hooks";
import type { Listing } from "@/api/types";
import { conditionsFromFolders, fillSummary } from "./fill";

/** What filling from `folder` would make ("4 conditions, 15 stacks"), counted the way the fill counts, from the same listings. */
export function FillCount({ folder, className }: { folder: string; className?: string }) {
  const root = useFiles(folder);
  const folders = (root.data?.entries ?? []).filter((e) => e.kind === "folder");
  const subs = useQueries({ queries: folders.map((f) => ({ queryKey: keys.files(f.path), queryFn: () => api.files(f.path) })) });
  const ready = root.data && subs.every((q) => q.data);
  return (
    <span className={className} aria-live="polite">
      {ready ? fillSummary(conditionsFromFolders(root.data!, subs.map((q) => q.data as Listing))) : root.isError ? "" : "Counting stacks…"}
    </span>
  );
}
