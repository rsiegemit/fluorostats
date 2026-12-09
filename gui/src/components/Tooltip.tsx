import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cssVar } from "@/lib/color";
import { SHORTCUTS, type ShortcutId } from "@/lib/shortcuts";
import { Keys } from "./Keys";
import s from "./Tooltip.module.css";

/** How long the pointer rests before a tooltip shows (focus shows it at once): the --hint-delay
    token, which reduced motion sets to 0. */
export const hintDelayMs = () => parseFloat(cssVar("--hint-delay")) || 0;
/** The gap between a tooltip and its anchor, and the least room it keeps from the window's edge (--space-2). */
const GAP = 8;
const EDGE = 8;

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

/**
 * A tooltip's state, for any anchor: `hover()` shows it after a rest, `focus(el)` at once
 * when the keyboard moved the focus there (Tab, arrows), `hide()` or Escape take it away. Render `node`.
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
    timer.current = window.setTimeout(() => setOpen(true), hintDelayMs());
  }, []);
  const focus = useCallback((el: Element) => {
    if (navigating && el.matches(":focus-visible")) setOpen(true);
  }, []);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    const next = place(anchor.current.getBoundingClientRect(), tip.current.getBoundingClientRect(), placement);
    setPos((p) => (p && p.top === next.top && p.left === next.left ? p : next));
  }, [open, anchor, placement, content]); // content: a new text may change its size

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", hide, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
    };
  }, [open, hide]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const node =
    open && content
      ? createPortal(
          <div ref={tip} id={id} role="tooltip" className={s.tip} style={pos ?? { top: 0, left: 0, visibility: "hidden" }}>
            {content}
          </div>,
          document.body,
        )
      : null;
  return { open, id, hover, focus, hide, node };
}

/** A tooltip's words and, when the action has one, its keys ("Fit to window  F"). */
export function TipText({ text, shortcut }: { text: ReactNode; shortcut?: ShortcutId }) {
  if (!shortcut) return <>{text}</>;
  return (
    <span className={s.withKeys}>
      <span>{text}</span>
      <Keys keys={SHORTCUTS[shortcut].keys} />
    </span>
  );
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

/** Names the element it wraps on hover (after a rest) or keyboard focus (at once). */
export function Tooltip({ content, shortcut, placement, children, className }: TooltipProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const t = useTooltip(anchor, content ? <TipText text={content} shortcut={shortcut} /> : null, placement);
  return (
    <span
      ref={anchor}
      className={className ?? s.anchor}
      onPointerEnter={t.hover}
      onPointerLeave={t.hide}
      onPointerDown={t.hide}
      onFocus={(e) => t.focus(e.target)}
      onBlur={t.hide}
    >
      {children}
      {t.node}
    </span>
  );
}
