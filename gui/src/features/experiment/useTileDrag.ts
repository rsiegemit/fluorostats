// Dragging on the conditions: tiles move between and within conditions (the
// selection moves together when a selected tile is dragged), and stacks dragged
// in from the library are added, or set as a blank when dropped on the blank line.

import { useState, type DragEvent } from "react";
import { DRAG_TYPE } from "@/features/library/libraryModel";
import type { Action } from "./model";
import type { Condition } from "./draft";
import { isBlankName } from "@/lib/names";

/** The drag type of tiles moved on the sheet (the stack ids, as JSON). */
const TILE_TYPE = "application/x-fluorostats-tiles";

const has = (ev: DragEvent, type: string) => Array.from(ev.dataTransfer.types).includes(type);

/** Where a drop lands: before the stack at `index` of condition `id` (at the end when past it). */
export interface Slot {
  id: string;
  index: number;
}

/** The slot under the pointer among a row's tiles (elements carrying data-tile), in reading order. */
export function slotAt(tiles: readonly DOMRect[], x: number, y: number): number {
  const i = tiles.findIndex((r) => y < r.top || (y <= r.bottom && x < r.left + r.width / 2));
  return i < 0 ? tiles.length : i;
}

function tileRects(row: HTMLElement): DOMRect[] {
  return Array.from(row.querySelectorAll<HTMLElement>("[data-tile]")).map((el) => el.getBoundingClientRect());
}

interface DragDeps {
  selected: string[];
  usesBlanks: boolean;
  dispatch: (a: Action) => void;
}

/** Drag state for the whole sheet: what is being dragged and the slot it would land in. */
export function useTileDrag({ selected, usesBlanks, dispatch }: DragDeps) {
  const [dragging, setDragging] = useState<string[] | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [blankOver, setBlankOver] = useState<string | null>(null);

  const end = () => {
    setDragging(null);
    setSlot(null);
    setBlankOver(null);
  };

  const tile = (stackId: string) => ({
    draggable: true,
    onDragStart: (ev: DragEvent) => {
      const ids = selected.includes(stackId) ? selected : [stackId];
      ev.dataTransfer.setData(TILE_TYPE, JSON.stringify(ids));
      ev.dataTransfer.effectAllowed = "move";
      setDragging(ids);
    },
    onDragEnd: end,
  });

  const row = (c: Condition) => ({
    onDragOver: (ev: DragEvent<HTMLElement>) => {
      const moving = has(ev, TILE_TYPE);
      if (!moving && !has(ev, DRAG_TYPE)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = moving ? "move" : "copy";
      const index = slotAt(tileRects(ev.currentTarget), ev.clientX, ev.clientY);
      if (slot?.id !== c.id || slot.index !== index) setSlot({ id: c.id, index });
    },
    onDragLeave: (ev: DragEvent<HTMLElement>) => {
      if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setSlot(null);
    },
    onDrop: (ev: DragEvent<HTMLElement>) => {
      ev.preventDefault();
      const index = slotAt(tileRects(ev.currentTarget), ev.clientX, ev.clientY);
      const ids = ev.dataTransfer.getData(TILE_TYPE);
      const path = ev.dataTransfer.getData(DRAG_TYPE);
      if (ids) dispatch({ type: "moveStacks", stackIds: JSON.parse(ids) as string[], to: c.id, index });
      else if (path && usesBlanks && isBlankName(path) && !c.blanks.length) dispatch({ type: "addBlank", id: c.id, path });
      else if (path) dispatch({ type: "addStacks", id: c.id, paths: [path] });
      end();
    },
  });

  const blank = (c: Condition) => blankHandlers(c.id, setBlankOver, dispatch, end);

  return { dragging, slot, blankOver, tile, row, blank };
}

/** A library stack dropped on a condition's blank line becomes its blank. */
function blankHandlers(id: string, setOver: (id: string | null) => void, dispatch: (a: Action) => void, end: () => void) {
  return {
    onDragOver: (ev: DragEvent) => {
      if (!has(ev, DRAG_TYPE)) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.dataTransfer.dropEffect = "copy";
      setOver(id);
    },
    onDragLeave: () => setOver(null),
    onDrop: (ev: DragEvent) => {
      const path = ev.dataTransfer.getData(DRAG_TYPE);
      if (!path) return;
      ev.preventDefault();
      ev.stopPropagation();
      dispatch({ type: "addBlank", id, path });
      end();
    },
  };
}

export type TileDrag = ReturnType<typeof useTileDrag>;
