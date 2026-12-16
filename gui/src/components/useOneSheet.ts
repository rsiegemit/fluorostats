import { useLayoutEffect } from "react";

/** How to close the app-wide sheet that is open now (Settings, Help, Keyboard, the palette, the Library). */
let closeOpen: (() => void) | null = null;

/**
 * The app-wide sheets a menu or a shortcut opens show one at a time, as a Mac app's panels
 * do: opening one closes the one before it, so Escape never has a stack of sheets to undo.
 * `close` must keep its identity while the sheet is open (a useCallback).
 */
export function useOneSheet(open: boolean, close: () => void) {
  useLayoutEffect(() => {
    if (!open) return;
    const before = closeOpen;
    closeOpen = close;
    if (before && before !== close) before();
    return () => {
      if (closeOpen === close) closeOpen = null;
    };
  }, [open, close]);
}
