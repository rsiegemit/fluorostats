import { useEffect, useRef } from "react";
import { typingIn } from "@/lib/shortcuts";

/** Whether focus is nowhere in particular or on a region focused only to take keys (the viewer, or the image a stack opens on), not on a control Enter presses. */
const plainFocus = (t: EventTarget | null) =>
  t === document.body || (t instanceof HTMLElement && (t.getAttribute("tabindex") === "-1" || t.getAttribute("aria-roledescription") === "image") && !t.closest("[role='dialog'], [role='menu']"));

/** Enter updates the preview now, while no text field or control has the key. */
export function usePreviewKey(update: () => void, enabled: boolean) {
  const latest = useRef(update);
  latest.current = update;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      if (typingIn(e.target) || !plainFocus(e.target)) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
