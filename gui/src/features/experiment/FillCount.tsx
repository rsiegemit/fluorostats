import { useQuery } from "@tanstack/react-query";
import { keys } from "@/api/hooks";
import { conditionsFromFolders, fillSummary } from "./fill";
import { listTree } from "./fillFromFolder";

/** What filling from `folder` would make ("4 conditions, 15 stacks"), counted the way the fill counts, from the same listings, every level down. */
export function FillCount({ folder, usesBlanks, className }: { folder: string; usesBlanks: boolean; className?: string }) {
  const tree = useQuery({ queryKey: keys.fillTree(folder), queryFn: () => listTree(folder) });
  return (
    <span className={className} aria-live="polite">
      {tree.data ? fillSummary(conditionsFromFolders(tree.data.root, tree.data.subs, "split", tree.data.truncated, usesBlanks)) : tree.isError ? "" : "Counting stacks…"}
    </span>
  );
}
