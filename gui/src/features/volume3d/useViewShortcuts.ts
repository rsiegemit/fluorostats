import { useEffect, type RefObject } from "react";
import type { ViewPreset } from "./geometry";

const isTyping =(el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.getAttribute("role") === "slider");

/** R resets; 1, 2, 3 pick top, side and oblique. Only when focus is in `root` or nowhere in particular. */
export function useViewShortcuts(root: RefObject<HTMLElement | null>, view: (preset: ViewPreset | "reset") => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const t = e.target;
      if (t instanceof Node && t !== document.body && !root.current?.contains(t)) return;
      const preset = ({ r: "reset", R: "reset", "1": "top", "2": "side", "3": "oblique" } as const)[e.key as "r"];
      if (!preset) return;
      e.preventDefault();
      view(preset);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, view]);
}
