// Which stacks are selected for the bulk bar: a click selects one, Shift-click a
// range in on-screen order, Cmd/Ctrl-click adds or removes one.

import { useCallback, useMemo, useState } from "react";
import type { Draft } from "./model";
import { flatStacks } from "./stackEdits";

export interface Selection {
  ids: string[];
  /** Where a Shift-click range starts. */
  anchor: string | null;
}

export const noSelection: Selection = { ids: [], anchor: null };

export interface Modifiers {
  shift: boolean;
  /** Cmd on macOS, Ctrl elsewhere. */
  toggle: boolean;
}

/** The selection after a click on stack `id`; `order` is every stack id on screen, in order. */
export function clickSelect(sel: Selection, id: string, mods: Modifiers, order: readonly string[]): Selection {
  if (mods.shift && sel.anchor && order.includes(sel.anchor)) {
    const [a, b] = [order.indexOf(sel.anchor), order.indexOf(id)].sort((x, y) => x - y);
    const range = order.slice(a, b! + 1);
    return { ids: mods.toggle ? [...new Set([...sel.ids, ...range])] : range, anchor: sel.anchor };
  }
  if (mods.toggle) {
    const ids = sel.ids.includes(id) ? sel.ids.filter((x) => x !== id) : [...sel.ids, id];
    return { ids, anchor: id };
  }
  // A plain click on the only selected stack clears it, so a click can undo itself.
  if (sel.ids.length === 1 && sel.ids[0] === id) return noSelection;
  return { ids: [id], anchor: id };
}

/** The bulk bar's selection, kept to stacks that are still in the draft, in on-screen order. */
export function useSelection(draft: Draft) {
  const [sel, setSel] = useState<Selection>(noSelection);
  const order = useMemo(() => flatStacks(draft).map(({ stack }) => stack.id), [draft]);
  const ids = useMemo(() => order.filter((id) => sel.ids.includes(id)), [order, sel.ids]);
  const click = useCallback((id: string, mods: Modifiers) => setSel((s) => clickSelect(s, id, mods, order)), [order]);
  const clear = useCallback(() => setSel(noSelection), []);
  return { ids, click, clear };
}

export type StackSelection = ReturnType<typeof useSelection>;
