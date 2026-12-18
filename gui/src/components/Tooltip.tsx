import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { floatHome } from "./landmarks";
import { cssVar } from "@/lib/color";
import { capOf, SHORTCUTS, type ShortcutId } from "@/lib/shortcuts";
import { Keys } from "./Keys";
import s from "./Tooltip.module.css";

/** How long the pointer rests before a tooltip shows (focus shows it at once): the --hint-delay
    token, which reduced motion sets to 0. */
export const hintDelayMs = () => parseFloat(cssVar("--hint-delay")) || 0;
/** The gap between a tooltip and its anchor, and the least room it keeps from the window's edge (--space-2). */
const GAP = 8;
const EDGE = 8;
/** How long a tooltip waits once the pointer leaves its trigger or itself, so the pointer can
    cross the gap between them and rest on the tooltip (WCAG 1.4.13: hoverable). */
export const TIP_LEAVE_MS = 300;

export type Placement = "top" | "bottom" | "right";

/** Where the tooltip goes: beside `anchor`, kept inside the window, flipped when there is no room. */
function place(anchor: DOMRect, tip: DOMRect, placement: Placement): { top: number; left: number } {
  const clampX = (x: number) => Math.min(Math.max(EDGE, x), window.innerWidth - tip.width - EDGE);
  if (placement === "right") return { top: anchor.top + anchor.height / 2 - tip.height / 2, left: anchor.right + GAP };
  const above = anchor.top - GAP - tip.height;
  const below = anchor.bottom + GAP;
  const fitsBelow = below + tip.height <= window.innerHeight - EDGE;
  const top = placement === "top" ? (above >= EDGE ? above : below) : fitsBelow ? below : above;
  return { top, left: clampX(anchor.left + anchor.width / 2 - tip.width / 2) };
}

/** Keys that move focus on purpose; focus that arrives after any other key (Escape closing a
    sheet hands focus back to its button) is not the user asking about that control. */
const NAV_KEYS = new Set(["Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"]);
let navigating = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => (navigating = NAV_KEYS.has(e.key)), true);
  window.addEventListener("pointerdown", () => (navigating = false), true);
}

/** Whether the focus on `el` is the keyboard's own (a key that moves focus was the last thing pressed): focus the pointer gave a control is not a question about it. */
export const keyboardFocus = (el: Element) => navigating && el.matches(":focus-visible");

/** While a tooltip is open: Escape and a scroll take it away, and so does focus gone elsewhere (a sheet or the palette
    opened by its shortcut, another page shown): the pointer never left the anchor, but the tooltip no longer belongs
    to anything in view. */
function useTipDismissal(open: boolean, hide: () => void, anchor: RefObject<HTMLElement>, tip: RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Node | null;
      if (t && !anchor.current?.contains(t) && !tip.current?.contains(t)) hide();
    };
    // caught on the way down: a popover that closes on Escape stops it from reaching the window
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", hide, true);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", hide, true);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open, hide, anchor, tip]);
}

/**
 * A tooltip's state, for any anchor: `hover()` shows it after a rest, `focus(el)` at once
 * when the keyboard moved the focus there (Tab, arrows), `hide()` or Escape take it away, and
 * `leave()` takes it away unless the pointer comes back to the anchor or onto the tooltip
 * itself (WCAG 1.4.13: it stays while hovered, until dismissed). Render `node`.
 */
export function useTooltip(anchor: RefObject<HTMLElement>, content: ReactNode, placement: Placement = "bottom") {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const timer = useRef<number>();
  const tip = useRef<HTMLDivElement>(null);
  const id = useId();

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
    setPos(null);
  }, []);
  const hover = useCallback(() => {
    window.clearTimeout(timer.current);
    if (open) return; // back from the tooltip onto its anchor: it stays
    timer.current = window.setTimeout(() => setOpen(true), hintDelayMs());
  }, [open]);
  const leave = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(hide, TIP_LEAVE_MS);
  }, [hide]);
  const stay = useCallback(() => window.clearTimeout(timer.current), []);
  const focus = useCallback((el: Element) => {
    if (keyboardFocus(el)) setOpen(true);
  }, []);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    const next = place(anchor.current.getBoundingClientRect(), tip.current.getBoundingClientRect(), placement);
    // under a pixel apart is the same place: Firefox measures a tip at a fractional left a hair wider or narrower, and an
    // exact match placed it again on every render, without end (React's update-depth error)
    setPos((p) => (p && Math.abs(p.top - next.top) < 1 && Math.abs(p.left - next.left) < 1 ? p : next));
  }, [open, anchor, placement, content]); // content: a new text may change its size

  useTipDismissal(open, hide, anchor, tip);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const node =
    open && content
      ? createPortal(
          <div ref={tip} id={id} role="tooltip" className={s.tip} style={pos ?? { top: 0, left: 0, visibility: "hidden" }} onPointerEnter={stay} onPointerLeave={leave}>
            {content}
          </div>,
          floatHome(anchor.current),
        )
      : null;
  return { open, id, hover, leave, focus, hide, node };
}

/** A tooltip's words and, when the action has one, its keys ("Fit to window  F"). */
function TipText({ text, shortcut }: { text: ReactNode; shortcut?: ShortcutId }) {
  if (!shortcut) return <>{text}</>;
  return (
    <span className={s.withKeys}>
      <span>{text}</span>
      <Keys keys={SHORTCUTS[shortcut].keys} />
    </span>
  );
}

/** The tooltip's words, kept (not shown) for its description; `useDescribe` writes the description out. */
function Description({ id, content }: { id: string; content: ReactNode }) {
  return (
    <>
      <span hidden data-tip-words={id}>
        {content}
      </span>
      {/* hidden: read through aria-describedby only, never a second time in the reading order */}
      <span id={id} hidden />
    </>
  );
}

/** The control a tooltip's anchor holds: the one its description belongs to. */
const FOCUSABLE = "button, a[href], input, select, textarea, [tabindex]";

/** `trigger`'s aria-describedby without `id`, plus `id` when `add`. */
function describedBy(trigger: HTMLElement, id: string, add: boolean): void {
  const ids = [...(trigger.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((t) => t && t !== id), ...(add ? [id] : [])];
  if (ids.length) trigger.setAttribute("aria-describedby", ids.join(" "));
  else trigger.removeAttribute("aria-describedby");
}

/**
 * Describe the anchor's control by the tooltip (its aria-describedby, keeping any it had), saying
 * only what its name does not: the words are left out where they are the name (an icon button's
 * label), and nothing is linked when that leaves nothing to say.
 */
function useDescribe(anchor: RefObject<HTMLElement>, id: string, shortcut?: ShortcutId) {
  useEffect(() => {
    const trigger = anchor.current?.querySelector<HTMLElement>(FOCUSABLE);
    const description = document.getElementById(id);
    const source = anchor.current?.querySelector<HTMLElement>(`[data-tip-words="${CSS.escape(id)}"]`);
    if (!trigger || !description || !source) return;
    const words = (source.textContent ?? "").trim();
    const name = (trigger.getAttribute("aria-label") ?? trigger.textContent ?? "").trim();
    const keys = shortcut ? SHORTCUTS[shortcut].keys.map((k) => capOf(k)).join(" ") : "";
    const said = words === name ? "" : words;
    description.textContent = said && keys ? `${said}, shortcut ${keys}` : said || (keys && `Shortcut ${keys}`);
    describedBy(trigger, id, !!description.textContent);
    return () => describedBy(trigger, id, false);
  });
}

interface TooltipProps {
  /** What the element does, in a few words. */
  content: ReactNode;
  /** The action's shortcut, shown as key caps after the words. */
  shortcut?: ShortcutId;
  placement?: Placement;
  children: ReactNode;
  className?: string;
}

/** Names the element it wraps on hover (after a rest) or keyboard focus (at once), and describes it to screen readers. */
export function Tooltip({ content, shortcut, placement, children, className }: TooltipProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const t = useTooltip(anchor, content ? <TipText text={content} shortcut={shortcut} /> : null, placement);
  const descId = useId();
  useDescribe(anchor, descId, shortcut);
  return (
    <span
      ref={anchor}
      className={className ?? s.anchor}
      onPointerEnter={t.hover}
      onPointerLeave={t.leave}
      onPointerDown={t.hide}
      onFocus={(e) => t.focus(e.target)}
      onBlur={t.hide}
    >
      {children}
      {content && <Description id={descId} content={content} />}
      {t.node}
    </span>
  );
}
