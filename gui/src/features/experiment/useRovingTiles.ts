import { useState, type KeyboardEvent, type RefObject } from "react";
import type { DraftStack } from "./draft";
import { TILE_KEYS, tileAfter } from "@/lib/tileNav";

/**
 * A condition's tiles as one Tab stop (roving): the one that last had focus, else the first, takes Tab; ← → ↑ ↓, Home and
 * End move among them. A stack left out by the keyboard hands focus to its neighbour, else to Add, never to the page.
 * With `withSelection` (Delete), a tile among the `selected` stacks leaves out all of them, as the bulk bar's Leave out does.
 */
export function useRovingTiles(row: RefObject<HTMLElement | null>, add: RefObject<HTMLElement | null>, stacks: readonly DraftStack[], onLeaveOut: (ids: string[]) => void, selected: readonly string[] = []) {
  const [last, setLast] = useState<string | null>(null);
  const stop = stacks.some((st) => st.id === last) ? last : stacks[0]?.id;
  const onKeyDown = (ev: KeyboardEvent<HTMLElement>) => {
    const here = ev.target instanceof HTMLElement && ev.target.matches("[data-pick]") ? ev.target : null;
    if (!here || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || !TILE_KEYS.includes(ev.key)) return;
    ev.preventDefault();
    const all = [...(row.current?.querySelectorAll<HTMLElement>("[data-pick]") ?? [])];
    const boxes = all.map((el) => {
      const at = el.getBoundingClientRect();
      return { left: Math.round(at.left), top: Math.round(at.top) };
    });
    all[tileAfter(boxes, all.indexOf(here), ev.key)]?.focus();
  };
  const leaveOut = (i: number, withSelection = false) => {
    const id = stacks[i]!.id;
    const ids = withSelection && selected.includes(id) ? [...selected] : [id];
    const next = [...stacks.slice(i + 1), ...stacks.slice(0, i).reverse()].find((st) => !ids.includes(st.id));
    onLeaveOut(ids);
    requestAnimationFrame(() => (next ? row.current?.querySelector<HTMLElement>(`[data-stack="${next.id}"] [data-pick]`) : add.current?.querySelector<HTMLElement>("button"))?.focus());
  };
  return { stop, onFocus: setLast, onKeyDown, leaveOut };
}
