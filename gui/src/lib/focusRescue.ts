// Focus never falls to the page (WCAG 2.4.3). When the focused control disappears (a
// fill replaces its panel, Compare swaps a chart for its pane, a route changes after a
// run), focus moves to the heading of the nearest part of the screen that is still
// there. Dialogs, sheets and menus hand focus back themselves (useReturnFocus,
// usePopoverDismissal), so a control inside one is left to them.

const HEADING = "h1, h2, h3, [data-focus-landing]";
const OWNS_ITS_FOCUS = "dialog, [role='dialog'], [role='menu'], [role='listbox']";

/** `el` made focusable from script (not by Tab), then focused without scrolling the page. */
export function land(el: HTMLElement) {
  if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: "nearest" });
}

/** The heading to land on inside `scope`: the first one shown, else `scope` itself when it can take focus. */
function headingIn(scope: Element): HTMLElement | null {
  const h = [...scope.querySelectorAll<HTMLElement>(HEADING)].find((e) => e.getClientRects().length > 0);
  if (h) return h;
  return scope instanceof HTMLElement && scope.tabIndex >= 0 ? scope : null;
}

/** Where focus should go once a control, whose ancestors (nearest first, as they were) are given, has left the page. */
export function rescueTarget(ancestors: Element[]): HTMLElement | null {
  for (const a of ancestors) {
    if (!a.isConnected || a === document.body) continue;
    const h = headingIn(a);
    if (h) return h;
  }
  const main = document.querySelector("main");
  return main ? headingIn(main) : null;
}

const ancestorsOf = (el: Element) => {
  const out: Element[] = [];
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) out.push(n);
  return out;
};

/** How often, and how many times, to look again for a heading still loading after a route change. */
const RETRY_MS = 100;
const RETRIES = 20;

/** Watches for a focused control that disappears and lands focus on the nearest heading; returns the uninstaller.
    Removal is seen by a mutation observer: not every engine fires focusout for a removed element. */
export function installFocusRescue(): () => void {
  let held: { el: Element; ancestors: Element[] } | null = null;
  const onIn = (e: FocusEvent) => {
    const el = e.target;
    held = el instanceof Element && el !== document.body && !el.closest(OWNS_ITS_FOCUS) ? { el, ancestors: ancestorsOf(el) } : null;
  };
  const rescue = (ancestors: Element[], tries: number) => {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (document.querySelector("dialog[open]")) return;
    const to = rescueTarget(ancestors);
    if (to) land(to);
    else if (tries > 0) window.setTimeout(() => rescue(ancestors, tries - 1), RETRY_MS);
  };
  const observer = new MutationObserver(() => {
    if (!held || held.el.isConnected) return;
    const { ancestors } = held;
    held = null;
    window.setTimeout(() => rescue(ancestors, RETRIES));
  });
  // focus moved away on purpose (a click on the image, another window): nothing to rescue later
  const onOut = (e: FocusEvent) => {
    const el = e.target;
    window.setTimeout(() => {
      if (held?.el === el && held.el.isConnected) held = null;
    });
  };
  document.addEventListener("focusin", onIn);
  document.addEventListener("focusout", onOut);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("focusin", onIn);
    document.removeEventListener("focusout", onOut);
    observer.disconnect();
  };
}
