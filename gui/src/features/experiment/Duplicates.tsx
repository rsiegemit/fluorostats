import { type ReactNode, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { Button, Notice, NoticeActions } from "@/components";
import { basename, dirname, listed } from "@/lib/format";
import type { Draft } from "./model";
import ws from "./ExperimentWorkspace.module.css";

export interface DuplicateGroup {
  paths: string[];
  how: "link" | "copy";
}

/** The files of a run that are one stack (links to one file, byte-identical copies), asked of the server once the list
    is known; `pending` while it is asked. */
export function useDuplicates(paths: readonly string[]): { groups: DuplicateGroup[]; pending: boolean } {
  const enabled = paths.length > 1;
  const q = useQuery({ queryKey: keys.duplicates(paths), queryFn: () => api.duplicates(paths), enabled, staleTime: Infinity });
  return { groups: q.data ?? [], pending: enabled && q.isPending };
}

/** Every file of each group but its first: the copies a run would count again. */
export const copiesOf = (groups: readonly DuplicateGroup[]) => groups.flatMap((g) => g.paths.slice(1));

/** Copies that sit in more than one condition, with the condition of each path. */
export interface AcrossGroup {
  group: DuplicateGroup;
  at: [path: string, condition: string][];
}

/** Copies joining the same conditions in the same way: one question, "keep in A" or "keep in B". */
export interface AcrossBucket {
  conditions: string[];
  how: DuplicateGroup["how"];
  groups: AcrossGroup[];
}

export interface PlacedDuplicates {
  /** Byte-identical copies within one condition: a run can count them (the user's choice). */
  copies: DuplicateGroup[];
  /** One file reached through a link, within one condition: a run reads it once, so the link must go. */
  links: DuplicateGroup[];
  /** Copies or links across conditions: the user chooses the condition each stays in. */
  across: AcrossBucket[];
}

/** The duplicate groups sorted by where their files sit in `draft`: within one condition, or across several. */
export function placeDuplicates(groups: readonly DuplicateGroup[], draft: Draft): PlacedDuplicates {
  const conditionOf = new Map(draft.conditions.flatMap((c) => c.stacks.map((st) => [st.path, c.name.trim()] as const)));
  const order = draft.conditions.map((c) => c.name.trim());
  const placed: PlacedDuplicates = { copies: [], links: [], across: [] };
  for (const group of groups) {
    const at = group.paths.map((p): [string, string] => [p, conditionOf.get(p) ?? ""]);
    const names = [...new Set(at.map(([, c]) => c))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (names.length < 2) {
      (group.how === "link" ? placed.links : placed.copies).push(group);
      continue;
    }
    const bucket = placed.across.find((b) => b.how === group.how && b.conditions.join("\n") === names.join("\n"));
    if (bucket) bucket.groups.push({ group, at });
    else placed.across.push({ conditions: names, how: group.how, groups: [{ group, at }] });
  }
  return placed;
}

/** The files of a group by name, with their folder when the names alone are alike ("A/x.oib and B/x.oib"). */
const namesOf = (paths: readonly string[]) => {
  const names = paths.map(basename);
  return new Set(names).size < names.length ? paths.map((p) => `${basename(dirname(p))}/${basename(p)}`) : names;
};

/** The question about stacks in the experiment more than once: the groups placed, whether it is still open (Run waits),
    and Keep for the copies within a condition (the only answer that leaves the experiment as it is). */
export function useDuplicateQuestion(groups: readonly DuplicateGroup[], draft: Draft) {
  const placed = placeDuplicates(groups, draft);
  const [kept, setKept] = useState<string | null>(null);
  const copiesKey = JSON.stringify(placed.copies);
  const copiesOpen = placed.copies.length > 0 && kept !== copiesKey;
  return { ...placed, copiesOpen, open: copiesOpen || placed.links.length > 0 || placed.across.length > 0, keep: () => setKept(copiesKey) };
}

export type DuplicateQuestion = ReturnType<typeof useDuplicateQuestion>;

/** Every file the question is about. */
export const duplicatePaths = (q: DuplicateQuestion): string[] =>
  [...q.copies, ...q.links, ...q.across.flatMap((b) => b.groups.map(({ group }) => group))].flatMap((g) => g.paths);

/** The question without the files set `aside` (taken for blanks a run leaves out): a group with one file left is no
    longer in the run twice. */
export function setAside(q: DuplicateQuestion, aside: readonly string[]): DuplicateQuestion {
  if (!aside.length) return q;
  const kept = (g: DuplicateGroup) => g.paths.filter((p) => !aside.includes(p)).length > 1;
  const across = q.across.map((b) => ({ ...b, groups: b.groups.filter(({ group }) => kept(group)) })).filter((b) => b.groups.length > 0);
  const links = q.links.filter(kept);
  const copies = q.copies.filter(kept);
  const copiesOpen = q.copiesOpen && copies.length > 0;
  return { ...q, across, links, copies, copiesOpen, open: copiesOpen || links.length > 0 || across.length > 0 };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** One sentence and its files, then the answers. */
function Asked({ id, text, items, children }: { id: string; text: string; items: string[]; children: ReactNode }) {
  return (
    <Notice tone="warn">
      <span id={id}>{text}</span>
      {items.length > 0 && (
        <ul className={ws.failedFiles}>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      <NoticeActions>{children}</NoticeActions>
    </Notice>
  );
}

/** Copies across conditions: each named in its condition, kept in the one the user picks. */
function AcrossQuestion({ bucket, index, onLeaveOut }: { bucket: AcrossBucket; index: number; onLeaveOut: (paths: string[]) => void }) {
  const n = bucket.groups.length;
  const how = bucket.how === "link" ? ", the same file reached through a link" : ", as byte-identical copies";
  const text = `${n === 1 ? "A stack is" : `${n} stacks are`} in both ${listed(bucket.conditions)}${how}: keep ${n === 1 ? "it" : "each"} in one condition.`;
  const items = bucket.groups.map(({ at }) => listed(namesOf(at.map(([p]) => p)).map((name, i) => `${name} (${at[i]![1]})`)));
  const id = `run-duplicates-across-${index}`;
  const keepIn = (condition: string) => onLeaveOut(bucket.groups.flatMap(({ at }) => at.flatMap(([p, c]) => (c === condition ? [] : [p]))));
  return (
    <Asked id={id} text={text} items={items}>
      {bucket.conditions.map((c) => (
        <Button key={c} size="sm" onClick={() => keepIn(c)} aria-describedby={id}>
          {`Keep in ${c}`}
        </Button>
      ))}
    </Asked>
  );
}

/** Links within a condition: a run reads a file once, so leaving the links out is the one answer. */
function LinksQuestion({ links, onLeaveOut }: { links: DuplicateGroup[]; onLeaveOut: (paths: string[]) => void }) {
  const gone = copiesOf(links);
  const one = links.length === 1;
  const text = one
    ? `${listed(namesOf(links[0]!.paths))} are one file, reached through a link: a run reads each file once.`
    : `${gone.length} stacks are files found again through a link: a run reads each file once.`;
  return (
    <Asked id="run-duplicates-links" text={text} items={one ? [] : links.map((g) => listed(namesOf(g.paths)))}>
      <Button size="sm" onClick={() => onLeaveOut(gone)} aria-describedby="run-duplicates-links">
        {gone.length === 1 ? "Leave the link out" : `Leave the ${gone.length} links out`}
      </Button>
    </Asked>
  );
}

/** Copies within a condition: left out, or kept as further samples. */
function CopiesQuestion({ copies, onLeaveOut, onKeep }: { copies: DuplicateGroup[]; onLeaveOut: (paths: string[]) => void; onKeep: () => void }) {
  const gone = copiesOf(copies);
  const one = copies.length === 1;
  const text = one
    ? `${listed(namesOf(copies[0]!.paths))} are byte-identical copies: the run would count ${plural(gone.length, "the copy as a further sample", "the copies as further samples")}.`
    : `${gone.length} stacks are byte-identical copies of others in their condition: the run would count them as further samples.`;
  return (
    <Asked id="run-duplicates-copies" text={text} items={one ? [] : copies.map((g) => listed(namesOf(g.paths)))}>
      <Button size="sm" onClick={() => onLeaveOut(gone)} aria-describedby="run-duplicates-copies">
        {gone.length === 1 ? "Leave the copy out" : `Leave the ${gone.length} copies out`}
      </Button>
      <Button size="sm" onClick={onKeep} aria-describedby="run-duplicates-copies">
        Keep them
      </Button>
    </Asked>
  );
}

/** Run's questions about stacks that are in the experiment more than once: only answers that can run are offered. */
export function DuplicatesQuestion({ question, onLeaveOut }: { question: DuplicateQuestion; onLeaveOut: (paths: string[]) => void }) {
  if (!question.open) return null;
  return (
    <>
      {question.across.map((bucket, i) => (
        <AcrossQuestion key={bucket.conditions.join("\n") + bucket.how} bucket={bucket} index={i} onLeaveOut={onLeaveOut} />
      ))}
      {question.links.length > 0 && <LinksQuestion links={question.links} onLeaveOut={onLeaveOut} />}
      {question.copiesOpen && <CopiesQuestion copies={question.copies} onLeaveOut={onLeaveOut} onKeep={question.keep} />}
    </>
  );
}
