import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button, IconButton } from "@/components";
import { useModKey } from "@/lib/useModKey";
import { type Action, count, type Draft, stackName } from "./model";
import { flatStacks } from "./stackEdits";
import s from "./BulkBar.module.css";
import l from "./ExperimentWorkspace.module.css";

/** How long the Undo stays offered. */
const UNDO_MS = 10_000;

interface Undo {
  draft: Draft;
  text: string;
}

/** Leave stacks out of the run, or remove a whole condition, in one step, with the draft as it
    was kept for an Undo (the bar's button, or ⌘Z while it shows). */
export function useLeaveOut(draft: Draft, dispatch: (a: Action) => void) {
  const [undo, setUndo] = useState<Undo | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(t);
  }, [undo]);
  const leaveOut = (ids: string[]) => {
    const gone = flatStacks(draft).filter(({ stack }) => ids.includes(stack.id));
    if (!gone.length) return;
    setUndo({ draft, text: gone.length === 1 ? `${stackName(gone[0]!.stack)} left out` : `${gone.length} stacks left out` });
    dispatch({ type: "removeStacks", stackIds: ids });
  };
  const removeCondition = (id: string) => {
    const c = draft.conditions.find((x) => x.id === id);
    if (!c) return;
    const name = c.name.trim() || "The condition";
    setUndo({ draft, text: c.stacks.length ? `${name} removed, with its ${count(c.stacks.length, "stack")}` : `${name} removed` });
    dispatch({ type: "removeCondition", id });
  };
  const restore = () => {
    if (undo) dispatch({ type: "load", draft: undo.draft });
    setUndo(null);
  };
  useModKey("z", () => undo && restore());
  return { leaveOut, removeCondition, undo: undo?.text ?? null, restore, dismiss: () => setUndo(null) };
}

/** The stacks left out of the run, still listed under the conditions, each with the condition it came from and Put back. */
export function LeftOutList({ draft, dispatch }: { draft: Draft; dispatch: (a: Action) => void }) {
  const kept = draft.leftOutStacks ?? [];
  if (!kept.length || !draft.conditions.length) return null;
  const from = (id: string) => draft.conditions.find((c) => c.id === id)?.name.trim() || draft.conditions[0]!.name.trim() || "the first condition";
  return (
    <section className={l.leftOut} aria-labelledby="left-out-title">
      <h2 id="left-out-title" className={l.leftOutTitle}>
        Left out of the run ({kept.length})
      </h2>
      <ul className={l.leftOutList}>
        {kept.map(({ stack, from: id }) => (
          <li key={stack.path} className={l.leftOutItem}>
            <span className={l.leftOutName} title={stack.path}>
              {stackName(stack)}
            </span>
            <span className={l.leftOutFrom}>from {from(id)}</span>
            <Button variant="quiet" size="sm" onClick={() => dispatch({ type: "restoreStack", path: stack.path })} aria-label={`Put ${stackName(stack)} back in ${from(id)}`}>
              Put back
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The bar after stacks were left out: what went, and Undo. */
export function UndoBar({ text, onUndo, onDismiss }: { text: string; onUndo: () => void; onDismiss: () => void }) {
  return (
    <div className={s.bar} role="status">
      <span className={s.count}>{text}</span>
      <Button variant="quiet" onClick={onUndo}>
        Undo
      </Button>
      <IconButton size="sm" label="Dismiss" icon={<X {...ICON} />} onClick={onDismiss} />
    </div>
  );
}
