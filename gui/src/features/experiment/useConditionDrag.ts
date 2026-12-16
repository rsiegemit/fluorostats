// Whole conditions dragged by their grip to another place in the list (the grip's
// ↑ and ↓ keys are the keyboard path to the same).

import { useState, type DragEvent } from "react";
import type { Action } from "./model";
import type { Condition } from "./draft";

/** The drag type of a condition being moved (its id). */
const CONDITION_TYPE = "application/x-fluorostats-condition";

/** Where a condition dropped on row `index` lands: before that row in its top half, after it in its bottom half. */
export function dropIndex(index: number, top: number, height: number, y: number): number {
  return y < top + height / 2 ? index : index + 1;
}

const carries = (ev: DragEvent) => Array.from(ev.dataTransfer.types).includes(CONDITION_TYPE);
const landing = (ev: DragEvent<HTMLElement>, index: number) => {
  const r = ev.currentTarget.getBoundingClientRect();
  return dropIndex(index, r.top, r.height, ev.clientY);
};

/** Drag state for reordering conditions: which one moves and where it would land (before the row at `target`). */
export function useConditionDrag(dispatch: (a: Action) => void) {
  const [moving, setMoving] = useState<string | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const end = () => {
    setMoving(null);
    setTarget(null);
  };

  const grip = (c: Condition) => ({
    draggable: true,
    onDragStart: (ev: DragEvent<HTMLElement>) => {
      ev.dataTransfer.setData(CONDITION_TYPE, c.id);
      ev.dataTransfer.effectAllowed = "move";
      // the whole row goes with the pointer, not just the grip
      const row = ev.currentTarget.closest("section");
      if (row) ev.dataTransfer.setDragImage(row, 12, 12);
      setMoving(c.id);
    },
    onDragEnd: end,
  });

  const row = (index: number) => ({
    onDragOver: (ev: DragEvent<HTMLElement>) => {
      if (!carries(ev)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = "move";
      const at = landing(ev, index);
      if (at !== target) setTarget(at);
    },
    onDrop: (ev: DragEvent<HTMLElement>) => {
      const id = ev.dataTransfer.getData(CONDITION_TYPE);
      if (!id) return;
      ev.preventDefault();
      dispatch({ type: "placeCondition", id, index: landing(ev, index) });
      end();
    },
  });

  return { moving, target, grip, row };
}

export type ConditionDrag = ReturnType<typeof useConditionDrag>;
