import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { Button, Notice, NoticeActions } from "@/components";
import { listed } from "@/lib/format";
import type { Condition, Draft } from "./draft";
import { newId } from "./model";
import { colorAt } from "./stackEdits";

/** A condition holding the stacks of same-named folders of different parents ("day 1" under Ctrl and under Drug A), as the
    package finds it (`/api/conditions/pooled`, the rule of the CLI's `conditions_pooled` note): each folder named from the
    folders' common parent ("Ctrl/day 1"), with the condition's stacks in it. */
export type PooledCondition = Awaited<ReturnType<typeof api.pooled>>[number];

/** `draft` with each pooled condition made one condition per folder, named by it: the first keeps the original's place
    and id (a control stays the control), the rest follow it, each with the same blanks. */
export function keepApart(draft: Draft, pooled: readonly PooledCondition[]): Draft {
  const apart = new Map(pooled.map((p) => [p.condition, p.folders]));
  let colors = draft.conditions.length;
  const conditions = draft.conditions.flatMap((c): Condition[] => {
    const folders = apart.get(c.name);
    if (!folders) return [c];
    return folders.map((f, i) => ({
      ...c,
      id: i === 0 ? c.id : newId("c"),
      name: f.name,
      color: i === 0 ? c.color : colorAt(colors++),
      blanks: [...c.blanks],
      stacks: c.stacks.filter((st) => f.paths.includes(st.path)),
    }));
  });
  return { ...draft, conditions };
}

/** The question in a sentence: which condition pools which folders. */
export const pooledText = (found: readonly PooledCondition[]): string => {
  const one = (p: PooledCondition) => `“${p.condition}” holds the stacks of ${listed(p.folders.map((f) => f.name))}`;
  return `${found.map(one).join("; ")}: folders of one name under different folders, which a run compares as one condition. Merge them into one condition, or keep them apart?`;
};

/** The conditions of `draft` that pool same-named folders, asked of the package when `ask` (the user named the folder
    level that names the conditions: a fill that read replicate or date folders said so itself), and the question about
    them: open until the user merges them (the run compares them as one) or keeps them apart (one condition each). */
export function usePooledQuestion(draft: Draft, load: (draft: Draft) => void, ask: boolean) {
  const conditions = draft.conditions.map((c) => ({ name: c.name, paths: c.stacks.map((st) => st.path) }));
  const enabled = ask && conditions.some((c) => c.paths.length > 1);
  const q = useQuery({ queryKey: ["pooled", conditions], queryFn: () => api.pooled(conditions), enabled, staleTime: Infinity });
  const found = enabled ? (q.data ?? []) : [];
  const key = JSON.stringify(found);
  const [merged, setMerged] = useState<string | null>(null);
  return {
    found,
    open: found.length > 0 && merged !== key,
    pending: enabled && q.isPending,
    merge: () => setMerged(key),
    keepApart: () => load(keepApart(draft, found)),
  };
}

export type PooledQuestion = ReturnType<typeof usePooledQuestion>;

/** Run's question about conditions that pool same-named folders: both answers can run. */
export function PooledQuestionView({ question }: { question: PooledQuestion }) {
  if (!question.open) return null;
  const names = question.found.flatMap((p) => p.folders.map((f) => `“${f.name}”`));
  return (
    <Notice tone="warn">
      <span id="run-pooled">{pooledText(question.found)}</span>
      <NoticeActions>
        <Button size="sm" onClick={question.merge} aria-describedby="run-pooled">
          Merge into one condition
        </Button>
        <Button size="sm" onClick={question.keepApart} aria-describedby="run-pooled">
          {`Keep apart as ${listed(names)}`}
        </Button>
      </NoticeActions>
    </Notice>
  );
}
