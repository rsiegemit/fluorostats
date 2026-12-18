import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";
import { ICON } from "@/components/icon";
import { ActionMenu, announce, Button, IconButton } from "@/components";
import { land } from "@/lib/focusRescue";
import { useModKey } from "@/lib/useModKey";
import { leftOutNoun } from "@/lib/leftOutNoun";
import { reasonAmong } from "@/lib/methodsLeftOut";
import { type Action, leftOutHome, stackName } from "./model";
import { flatStacks } from "./stackEdits";
import s from "./BulkBar.module.css";
import l from "./ExperimentWorkspace.module.css";
import type { Draft } from "./draft";
import { count, namesApart } from "@/lib/format";
import type { DraftStack, LeftOutStack } from "./draft";

/** How long the Undo stays offered. */
const UNDO_MS = 10_000;

interface Undo {
  draft: Draft;
  text: string;
  /** Where focus goes once undone (a CSS selector): what came back, never the page's heading. */
  focus: string;
}

/** The names the left-out stacks are listed by: each its own name, except those two or more share ("p" for p.jpg and p.png), which
    take their whole file names, extension included (`namesApart`), so no two rows read alike (r29 real-data N-1); so do
    those named like a stack kept in the run (`inRun`), with the folder that tells which file was left out (r31 real-data N-1). */
export function leftOutNames(kept: readonly LeftOutStack[], inRun: readonly DraftStack[] = []): string[] {
  const names = kept.map((x) => stackName(x.stack));
  const apart = namesApart([...kept.map((x) => x.stack.path), ...inRun.map((st) => st.path)]);
  return names.map((n, i) => (names.some((m, j) => j !== i && m === n) || inRun.some((st) => stackName(st) === n) ? apart[i]! : n));
}

/** Leave stacks out of the run, or remove a whole condition, in one step, with the draft as it
    was kept for an Undo (the bar's button, or ⌘Z while it shows). */
export function useLeaveOut(draft: Draft, dispatch: (a: Action) => void, noun = "stack", unusable: ReadonlyMap<string, string> = new Map()) {
  const [undo, setUndo] = useState<Undo | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(t);
  }, [undo]);
  /** `why`: the reason a step leaves them out (one for all, or by stack id), for the run's record; none when the user chose to. */
  const leaveOut = (ids: string[], why?: string | Readonly<Record<string, string>>) => {
    const gone = flatStacks(draft).filter(({ stack }) => ids.includes(stack.id));
    if (!gone.length) return;
    const reasons = typeof why === "string" ? Object.fromEntries(ids.map((id) => [id, why])) : why;
    // files that could not be read or measured are files, never stacks (r14 walk-1 N-3)
    const said = leftOutNoun(gone.map(({ stack }) => stack.path), Object.fromEntries(gone.flatMap(({ stack }) => (reasons?.[stack.id] ? [[stack.path, reasons[stack.id]!]] : []))), noun);
    const text = gone.length === 1 ? `${stackName(gone[0]!.stack)} left out` : `${gone.length} ${said}s left out`;
    setUndo({ draft, text, focus: `[data-stack="${CSS.escape(gone[0]!.stack.id)}"] [role="button"]` });
    dispatch({ type: "removeStacks", stackIds: ids, ...(reasons ? { why: reasons } : {}) });
  };
  /** Remove conditions in one step, one Undo for all: "Gel A removed, with its 2 stacks", or "7 conditions removed". */
  const removeConditions = (ids: readonly string[]) => {
    const gone = draft.conditions.filter((x) => ids.includes(x.id));
    if (!gone.length) return;
    const c = gone[0]!;
    const name = c.name.trim() || "The condition";
    const stacks = gone.reduce((n, x) => n + x.stacks.length, 0);
    const text = gone.length > 1 ? `${gone.length} conditions removed${stacks ? `, with their ${count(stacks, noun)}` : ""}` : stacks ? `${name} removed, with its ${count(stacks, noun)}` : `${name} removed`;
    setUndo({ draft, text, focus: `#${CSS.escape(`cond-${c.id}`)} input` });
    // files that could not be read go on the run's record as left out, with why, before their condition goes (r21 N12)
    const dead = gone.flatMap((x) => x.stacks).filter((st) => unusable.has(st.path));
    if (dead.length) dispatch({ type: "removeStacks", stackIds: dead.map((st) => st.id), why: Object.fromEntries(dead.map((st) => [st.id, unusable.get(st.path)!])) });
    for (const x of gone) dispatch({ type: "removeCondition", id: x.id });
  };
  const removeCondition = (id: string) => removeConditions([id]);
  /** Replace the draft in one step, with an Undo: the conditions a button read afresh. */
  const replace = (next: Draft, text: string) => {
    setUndo({ draft, text, focus: `#${CSS.escape(`cond-${next.conditions[0]?.id ?? ""}`)} input` });
    dispatch({ type: "load", draft: next });
  };
  /** Undo: the draft as it was, said aloud, and focus on what came back once it is drawn (r13 a11y L3). */
  const restore = () => {
    if (undo) {
      dispatch({ type: "load", draft: undo.draft });
      announce(`Undone: ${undo.text}`);
      const { focus } = undo;
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(focus);
        if (el) land(el);
      });
    }
    setUndo(null);
  };
  /** Put a left-out stack back where it came from, or in the condition `into`, with an Undo. */
  const putBack = (path: string, into?: string) => {
    const all = draft.leftOutStacks ?? [];
    const at = all.findIndex((x) => x.stack.path === path);
    const kept = all[at];
    const home = kept && (into ? draft.conditions.find((c) => c.id === into) : leftOutHome(draft, kept));
    if (!kept || !home) return;
    setUndo({ draft, text: `${leftOutNames(all, draft.conditions.flatMap((c) => c.stacks))[at]!} put back in ${home.name.trim() || "its condition"}`, focus: "#left-out-title" });
    dispatch({ type: "restoreStack", path, ...(into ? { into } : {}) });
  };
  useModKey("z", () => undo && restore());
  return { leaveOut, removeCondition, removeConditions, replace, putBack, undo: undo?.text ?? null, restore, dismiss: () => setUndo(null) };
}

/** The stacks left out of the run, still listed under the conditions, each with the condition it came from and Put
    back; one from no condition (set aside by the fill, or whose condition is gone) is put in the condition chosen. */
export function LeftOutList({ draft, onPutBack }: { draft: Draft; onPutBack: (path: string, into?: string) => void }) {
  const kept = draft.leftOutStacks ?? [];
  const names = leftOutNames(kept, draft.conditions.flatMap((c) => c.stacks));
  if (!kept.length || !draft.conditions.length) return null;
  // "which is measured instead" only of a stack that is measured: not of one left out too (r31 real-data F2)
  const left = new Set(kept.map((x) => x.stack.path.split(/[\\/]/).pop()!));
  const choices = (path: string) => draft.conditions.map((c) => ({ key: c.id, label: c.name.trim() || "Unnamed condition", onSelect: () => onPutBack(path, c.id) }));
  return (
    <section className={l.leftOut} aria-labelledby="left-out-title">
      <h2 id="left-out-title" className={l.leftOutTitle}>
        Left out of the run ({kept.length})
      </h2>
      <ul className={l.leftOutList}>
        {kept.map((x, i) => {
          const { stack } = x;
          const name = names[i]!;
          const home = leftOutHome(draft, x)?.name.trim() || null;
          return (
            <li key={stack.path} className={l.leftOutItem}>
              <span className={l.leftOutName} title={stack.path}>
                {name}
              </span>
              <span className={l.leftOutFrom}>{[home ? `from ${home}` : "not in any condition", reasonAmong(draft.leftOutWhy?.[stack.path], left)].filter(Boolean).join(" · ")}</span>
              {home ? (
                <Button variant="quiet" size="sm" onClick={() => onPutBack(stack.path)} aria-label={`Put back ${name} in ${home}`}>
                  Put back
                </Button>
              ) : (
                <ActionMenu label={`Put in a condition: ${name}`} text="Put in…" items={choices(stack.path)} />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The bar after stacks were left out: what went, and Undo. */
export function UndoBar({ text, onUndo, onDismiss }: { text: string; onUndo: () => void; onDismiss: () => void }) {
  const id = useId();
  // only the words are live: a status holding its buttons read them out with every change
  return (
    <div className={s.bar} role="group" aria-labelledby={id}>
      <span id={id} className={s.count} role="status">
        {text}
      </span>
      <Button variant="quiet" onClick={onUndo}>
        Undo
      </Button>
      <IconButton size="sm" label="Dismiss" icon={<X {...ICON} />} onClick={onDismiss} />
    </div>
  );
}
