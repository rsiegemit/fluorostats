import { useLayoutEffect, useRef } from "react";
import { isMac, typingIn } from "./shortcuts";

/** The platform's command key is down: ⌘ on a Mac (where Ctrl+letter edits text), Ctrl elsewhere. */
export const modKey = (e: Pick<KeyboardEvent, "metaKey" | "ctrlKey">, mac: boolean = isMac()) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

/** ⌘ on a Mac (Ctrl elsewhere) with `letter` runs `action`, unless the key is typed into a text field. */
export function useModKey(letter: string, action: () => void) {
  const latest = useRef(action);
  latest.current = action;
  // before paint, not after: the shortcut works as soon as its control is on screen, however busy the page
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!modKey(e) || e.altKey || e.shiftKey || e.key.toLowerCase() !== letter || typingIn(e.target)) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [letter]);
}
