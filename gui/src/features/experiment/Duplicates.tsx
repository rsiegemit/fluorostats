import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { Notice } from "@/components";
import { basename, listed } from "@/lib/format";
import s from "./RunPanel.module.css";

export interface DuplicateGroup {
  paths: string[];
  how: "link" | "copy";
}

/** The files of a run that are one stack (links to one file, byte-identical copies), asked of the server once the list is known. */
export function useDuplicates(paths: readonly string[]): DuplicateGroup[] {
  const q = useQuery({ queryKey: keys.duplicates(paths), queryFn: () => api.duplicates(paths), enabled: paths.length > 1, staleTime: Infinity });
  return q.data ?? [];
}

/** Every file of each group but its first: the copies a run would count again. */
export const copiesOf = (groups: readonly DuplicateGroup[]) => groups.flatMap((g) => g.paths.slice(1));

/** One group in words: "top3.oib and top5.oib are byte-identical copies", "a.oib and b.oib are one file (linked)". */
export function duplicateSentence(groups: readonly DuplicateGroup[]): string {
  const one = (g: DuplicateGroup) => `${listed(g.paths.map(basename))} ${g.how === "link" ? "are one file, reached through a link" : "are byte-identical copies"}`;
  const n = copiesOf(groups).length;
  const head = groups.length === 1 ? one(groups[0]!) : `${groups.length} stacks are here more than once (${groups.map(one).join("; ")})`;
  return `${head}: the run would count ${n === 1 ? "the copy" : `${n} copies`} as further samples.`;
}

/** Run's question about stacks that are in the experiment twice: leave out the copies, or keep them as they are. */
export function DuplicatesQuestion({ groups, onLeaveOut }: { groups: readonly DuplicateGroup[]; onLeaveOut: (paths: string[]) => void }) {
  const [kept, setKept] = useState<string | null>(null);
  const key = JSON.stringify(groups);
  if (!groups.length || kept === key) return null;
  const n = copiesOf(groups).length;
  return (
    <Notice tone="warn">
      <span id="run-duplicates">{duplicateSentence(groups)}</span>{" "}
      <button type="button" className={s.link} onClick={() => onLeaveOut(copiesOf(groups))} aria-describedby="run-duplicates">
        {n === 1 ? "Leave the copy out" : "Leave the copies out"}
      </button>{" "}
      <button type="button" className={s.link} onClick={() => setKept(key)} aria-describedby="run-duplicates">
        Keep them
      </button>
    </Notice>
  );
}
