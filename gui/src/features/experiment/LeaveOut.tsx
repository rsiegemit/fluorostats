import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button, IconButton } from "@/components";
import { type Action, type Draft, stackName } from "./model";
import { flatStacks } from "./stackEdits";
import s from "./BulkBar.module.css";

/** How long the Undo stays offered. */
const UNDO_MS = 10_000;

interface Undo {
  draft: Draft;
  text: string;
}

/** Leave stacks out of the run in one step, with the draft as it was kept for an Undo. */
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
  const restore = () => {
    if (undo) dispatch({ type: "load", draft: undo.draft });
    setUndo(null);
  };
  return { leaveOut, undo: undo?.text ?? null, restore, dismiss: () => setUndo(null) };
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
