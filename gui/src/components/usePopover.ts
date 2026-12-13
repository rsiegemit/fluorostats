import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** The gap between a popover and its anchor, and the least room it keeps from the window's right edge. */
const GAP = 6;
const EDGE = 8;

interface Size {
  width: number;
  height: number;
}

/**
 * Where a panel of `size` sits by an anchor: below it, right edges aligned; above it when
 * it would run past the window's bottom and fits above; else shifted up into the window.
 * Never past the left or right edge.
 */
export function placePopover(r: { top: number; bottom: number; right: number }, size: Size, view: Size) {
  const below = r.bottom + GAP;
  const above = r.top - GAP - size.height;
  const top = below + size.height <= view.height - EDGE ? below : above >= EDGE ? above : Math.max(EDGE, Math.min(below, view.height - EDGE - size.height));
  return { top, right: Math.max(EDGE, Math.min(view.width - r.right, view.width - EDGE - size.width)) };
}

/** Where a popover sits (see `placePopover`), kept in the window when it resizes or the panel's content grows. */
export function usePopoverPosition(anchor: RefObject<HTMLElement>, panel?: RefObject<HTMLElement>) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      const p = panel?.current?.getBoundingClientRect();
      if (r) setPos(placePopover(r, { width: p?.width ?? 0, height: p?.height ?? 0 }, { width: window.innerWidth, height: window.innerHeight }));
    };
    place();
    window.addEventListener("resize", place);
    const grows = panel?.current && typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (grows && panel?.current) grows.observe(panel.current);
    return () => {
      window.removeEventListener("resize", place);
      grows?.disconnect();
    };
  }, [anchor, panel]);

  return pos;
}

/** `el` when it matches `selector`, else the first element inside it that does. */
const selfOrInside = (el: HTMLElement | null, selector: string) => (el?.matches(selector) ? el : el?.querySelector<HTMLElement>(selector));

/** A menu's items the arrows move through: one natively disabled is skipped; one `aria-disabled` stays, to be heard with why. */
const ITEMS = "[role^='menuitem']:not(:disabled)";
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

/** The controls Tab stops on inside `panel`, in order: enabled, shown, not taken out by tabindex -1,
    and of a native radio group only its checked radio (its first when none is), as engines do. */
const TABBABLE = `${FOCUSABLE}, [tabindex]:not([tabindex='-1'])`;
const isRadioStop = (el: HTMLElement) => {
  if (!(el instanceof HTMLInputElement) || el.type !== "radio" || !el.name) return true;
  const group = [...(el.form ?? el.ownerDocument).querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(el.name)}"]`)];
  return el.checked || (!group.some((r) => r.checked) && group[0] === el);
};
export function tabStops(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.tabIndex >= 0 && !el.closest("[hidden], [inert]") && (el.checkVisibility?.() ?? true) && isRadioStop(el));
}

/** Whether Tab (or Shift+Tab when `back`) from `from` would leave `panel`: from its last stop
    forward, its first stop backward, or the panel itself. */
export function tabsOut(panel: HTMLElement, from: HTMLElement, back: boolean): boolean {
  const stops = tabStops(panel);
  if (!stops.length || from === panel) return true;
  return from === (back ? stops[0] : stops[stops.length - 1]);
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
      // back to the trigger, unless the close already put focus in the anchor (a stack tile, not its "Leave out" button);
      // focus still in the panel is not "back", though a panel rendered inside its anchor (Export) holds it there too
      const a = anchor.current;
      const active = document.activeElement;
      const inPanel = !!active && !!panel.current?.contains(active);
      if (inPanel || !a?.contains(active) || active === a) selfOrInside(a, "button")?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      const p = panel.current;
      if (e.key === "Escape") {
        e.stopPropagation();
        back();
        return;
      }
      if (!p || !p.contains(e.target as Node) || e.metaKey || e.ctrlKey) return;
      // a dialog keeps Tab inside until it would leave its first or last control: then it closes
      // back to its trigger, as a menu does at once, so focus never falls past a portalled panel
      if (e.key === "Tab" && p.getAttribute("role") === "dialog") {
        if (tabsOut(p, e.target as HTMLElement, e.shiftKey)) {
          e.preventDefault();
          back();
        }
        return;
      }
      if (!isMenu(p) || e.altKey) return;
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
