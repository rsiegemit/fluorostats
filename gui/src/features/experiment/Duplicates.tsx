import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { Button, Notice, NoticeActions } from "@/components";
import { basename, dirname, listed } from "@/lib/format";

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

/** At most this many groups are said one by one; the rest are counted. */
const SAID = 3;

/** The files of a group by name, with their folder when the names alone are alike ("A/x.oib and B/x.oib"). */
const namesOf = (paths: readonly string[]) => {
  const names = paths.map(basename);
  return new Set(names).size < names.length ? paths.map((p) => `${basename(dirname(p))}/${basename(p)}`) : names;
};

/** Groups found again folder for folder, one phrase per pair of folders ("19 stacks of B are in A too, through a link"), else one per group. */
function phrases(groups: readonly DuplicateGroup[]): string[] {
  const byFolders = new Map<string, DuplicateGroup[]>();
  for (const g of groups) {
    const key = `${g.how}\n${g.paths.map(dirname).join("\n")}`;
    byFolders.set(key, [...(byFolders.get(key) ?? []), g]);
  }
  return [...byFolders.values()].flatMap((same) => {
    const g = same[0]!;
    const folders = [...new Set(g.paths.map(dirname))];
    const how = g.how === "link" ? "the same files, reached through a link" : "byte-identical copies";
    if (same.length > 1 && folders.length > 1) return [`${same.length} stacks of ${basename(folders[0]!)} are in ${listed(folders.slice(1).map(basename))} too, as ${how}`];
    return same.map((one) => `${listed(namesOf(one.paths))} ${one.how === "link" ? "are one file, reached through a link" : "are byte-identical copies"}`);
  });
}

/** The groups in words, folder by folder and at most `SAID` phrases: "top3.oib and top5.oib are byte-identical copies". */
export function duplicateSentence(groups: readonly DuplicateGroup[]): string {
  const n = copiesOf(groups).length;
  const said = phrases(groups);
  const more = said.length > SAID ? `; and ${said.length - SAID} more` : "";
  const head = groups.length === 1 ? said[0]! : `${groups.length} stacks are here more than once (${said.slice(0, SAID).join("; ")}${more})`;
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
      <span id="run-duplicates">{duplicateSentence(groups)}</span>
      <NoticeActions>
        <Button size="sm" onClick={() => onLeaveOut(copiesOf(groups))} aria-describedby="run-duplicates">
          {n === 1 ? "Leave the copy out" : "Leave the copies out"}
        </Button>
        <Button size="sm" onClick={() => setKept(key)} aria-describedby="run-duplicates">
          Keep them
        </Button>
      </NoticeActions>
    </Notice>
  );
}
