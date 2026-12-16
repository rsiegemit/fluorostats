import { useEffect, useState } from "react";

/** The control that opened a menu which has since closed: a dialog opened from a menu item returns there. */
let lastTrigger: HTMLElement | null = null;
export const rememberTrigger = (el: HTMLElement | null) => {
  lastTrigger = el;
};

const focusable = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && el !== document.body && el.isConnected;

/**
 * Hands focus back to whatever had it when the component mounted (its opener) once it
 * unmounts, so closing a sheet or dialog never drops focus to the page. When the opener is
 * gone (a menu item), the menu's trigger takes it instead.
 */
export function useReturnFocus() {
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  useEffect(
    () => () => {
      // after the browser's own focus handling of a closing <dialog>, which picks <body> in Chromium
      window.setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const to = focusable(opener) ? opener : focusable(lastTrigger) ? lastTrigger : null;
        to?.focus({ preventScroll: true });
      });
    },
    [opener],
  );
}
