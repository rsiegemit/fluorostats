import { useEffect, useRef } from "react";
import { typingIn } from "./shortcuts";

/** ⌘ (Ctrl elsewhere) with `letter` runs `action`, unless the key is typed into a text field. */
export function useModKey(letter: string, action: () => void) {
  const latest = useRef(action);
  latest.current = action;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== letter || typingIn(e.target)) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [letter]);
}
