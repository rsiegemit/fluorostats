import { useState, type DragEvent } from "react";
import { DRAG_TYPE } from "@/features/library/libraryModel";
import { isBlankName } from "@/features/library/libraryModel";
import type { Action, Condition } from "./model";

type Zone = "block" | "blank";

const droppedPath = (ev: DragEvent) => ev.dataTransfer.getData(DRAG_TYPE) || null;
const accepts = (ev: DragEvent) => Array.from(ev.dataTransfer.types).includes(DRAG_TYPE);

/** Which part of a condition a library stack is being dragged over, and the handlers for
    the whole block and for its blank row: a drop adds the stack, or sets it as the blank. */
export function useConditionDrop(c: Condition, usesBlanks: boolean, dispatch: (a: Action) => void) {
  const [over, setOver] = useState<Zone | null>(null);

  const dragOver = (zone: Zone) => (ev: DragEvent) => {
    if (!accepts(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.dataTransfer.dropEffect = "copy";
    setOver(zone);
  };
  const drop = (zone: Zone) => (ev: DragEvent) => {
    const path = droppedPath(ev);
    setOver(null);
    if (!path) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (usesBlanks && (zone === "blank" || (isBlankName(path) && !c.blanks.length))) dispatch({ type: "addBlank", id: c.id, path });
    else dispatch({ type: "addStacks", id: c.id, paths: [path] });
  };

  return {
    over,
    block: {
      onDragOver: dragOver("block"),
      onDragLeave: (ev: DragEvent) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setOver(null);
      },
      onDrop: drop("block"),
    },
    blank: { onDragOver: dragOver("blank"), onDragLeave: () => setOver("block"), onDrop: drop("blank") },
  };
}

export type ConditionDrop = ReturnType<typeof useConditionDrop>;
