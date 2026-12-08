import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** Where a popover sits: just below `anchor`, right edges aligned, kept on screen when the window resizes. */
export function usePopoverPosition(anchor: RefObject<HTMLElement>) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);

  return pos;
}

/**
 * Takes focus when it opens and closes on Escape (returning focus to `anchor`)
 * or on a press outside both the panel and its anchor.
 */
export function usePopoverDismissal(panel: RefObject<HTMLElement>, anchor: RefObject<HTMLElement>, onClose: () => void) {
  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        anchor.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [panel, anchor, onClose]);
}
