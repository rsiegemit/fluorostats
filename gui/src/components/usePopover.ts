import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** The gap between a popover and its anchor, and the least room it keeps from the window's right edge. */
const GAP = 6;
const EDGE = 8;

/** Where a popover sits: just below `anchor`, right edges aligned, kept on screen when the window resizes. */
export function usePopoverPosition(anchor: RefObject<HTMLElement>) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + GAP, right: Math.max(EDGE, window.innerWidth - r.right) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  return pos;
}

/** `el` when it matches `selector`, else the first element inside it that does. */
const selfOrInside = (el: HTMLElement | null, selector: string) => (el?.matches(selector) ? el : el?.querySelector<HTMLElement>(selector));

const ITEMS = "[role^='menuitem']:not(:disabled):not([aria-disabled='true'])";
const FOCUSABLE = "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex='0']";
/** How long typed letters keep adding to one type-ahead search. */
const TYPEAHEAD_MS = 500;

const isMenu = (panel: HTMLElement) => panel.getAttribute("role") === "menu";

/** What takes focus when a popover opens: a menu's checked item, else its first item; anything
    else's first control (never a field in its middle); the panel itself when it has none. */
export function initialFocus(panel: HTMLElement): HTMLElement {
  if (isMenu(panel)) return panel.querySelector<HTMLElement>(`${ITEMS}[aria-checked='true']`) ?? panel.querySelector<HTMLElement>(ITEMS) ?? panel;
  return panel.querySelector<HTMLElement>(FOCUSABLE) ?? panel;
}

/** A menu's keys: ↑ ↓ move (wrapping), Home and End jump to the ends, letters jump to the next
    item that starts with them. Returns whether the key was the menu's. */
export function menuKey(panel: HTMLElement, key: string, typed: string): boolean {
  const items = [...panel.querySelectorAll<HTMLElement>(ITEMS)];
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[key];
  if (step !== undefined) {
    items[(step + items.length) % items.length]!.focus();
    return true;
  }
  if (key.length !== 1 || !typed.trim()) return false;
  const order = [...items.slice(at + (typed.length > 1 ? 0 : 1)), ...items.slice(0, at + (typed.length > 1 ? 0 : 1))];
  order.find((i) => (i.textContent ?? "").trim().toLowerCase().startsWith(typed))?.focus();
  return true;
}

/**
 * Takes focus when it opens (see `initialFocus`) and closes on Escape (returning focus to
 * `anchor`, or the button it wraps) or on a press outside both the panel and its anchor.
 * A `role="menu"` panel also takes the menu keys, and Tab closes it back to its trigger, as
 * native menus do, so the order of the page never reaches a menu portalled to its end.
 */
export function usePopoverDismissal(panel: RefObject<HTMLElement>, anchor: RefObject<HTMLElement>, onClose: () => void) {
  // the latest onClose, so a parent's new closure never repeats the opening focus
  const latest = useRef(onClose);
  useLayoutEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    const onClose = () => latest.current();
    // once placed: a popover is hidden until its position is known, and a hidden control takes no focus
    const placed = window.requestAnimationFrame(() => panel.current && initialFocus(panel.current).focus());
    let typed = "";
    let typedAt = 0;
    const back = () => {
      onClose();
      selfOrInside(anchor.current, "button")?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      const p = panel.current;
      if (e.key === "Escape") {
        e.stopPropagation();
        back();
        return;
      }
      if (!p || !isMenu(p) || !p.contains(e.target as Node) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Tab") {
        e.preventDefault();
        back();
        return;
      }
      const letter = e.key.length === 1 ? e.key.toLowerCase() : "";
      typed = letter && e.timeStamp - typedAt < TYPEAHEAD_MS ? typed + letter : letter;
      typedAt = e.timeStamp;
      if (menuKey(p, e.key, typed)) e.preventDefault();
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.cancelAnimationFrame(placed);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [panel, anchor]);
}
