import { useEffect, type RefObject } from "react";
import { singleKeysOn, typingIn } from "@/lib/shortcuts";
import type { ViewPreset } from "./geometry";

const isTyping = (el: EventTarget | null) => typingIn(el) || (el instanceof HTMLElement && el.getAttribute("role") === "slider");

/** Shift with 1, 2 or 3, by key position (Shift changes what the key prints). */
const PRESETS: Record<string, ViewPreset> = { Digit1: "top", Digit2: "side", Digit3: "oblique" };

/** The view a key asks for, or null: R resets; Shift 1, 2, 3 pick top, side and oblique (plain digits show or hide channels). */
export function presetFor(e: Pick<KeyboardEvent, "key" | "code" | "shiftKey">): ViewPreset | "reset" | null {
  if (e.shiftKey) return PRESETS[e.code] ?? null;
  return e.key === "r" || e.key === "R" ? "reset" : null;
}

/** The 3D view's keys (`presetFor`), only when focus is in `root` (WCAG 2.1.4). */
export function useViewShortcuts(root: RefObject<HTMLElement | null>, view: (preset: ViewPreset | "reset") => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const t = e.target;
      if (!(t instanceof Node) || !root.current?.contains(t) || (!e.shiftKey && !singleKeysOn())) return;
      const preset = presetFor(e);
      if (!preset) return;
      e.preventDefault();
      view(preset);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, view]);
}
