// Focus never falls to the page (WCAG 2.4.3). When the focused control disappears or
// is disabled (a fill replaces its panel, Compare swaps a chart for its pane, Run or Stop
// is pressed), focus moves to the heading of the nearest part of the screen that is still
// there; when the route changes with focus on the page, to the new view's heading. Dialogs, sheets and menus hand focus back themselves (useReturnFocus,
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
function rescueTarget(ancestors: Element[]): HTMLElement | null {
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

/** How long after a control is drawn away a control of the same id drawn again has the focus back. */
const RETURN_MS = 3000;

/** How often, and how many times, to look again for a heading still loading after a route change. */
const RETRY_MS = 100;
const RETRIES = 20;
/** A new view may wait on the server longer (a run's results under load): how many times to look for its title. */
const VIEW_RETRIES = 80;

/** Counts the user's key presses and clicks, so a view's landing still waiting gives way to them. */
let inputs = 0;
const onInput = () => {
  inputs += 1;
};

/** Set by a workspace about to change the route itself (Run, a run finishing): the new view takes focus. */
let ownMove = false;
export const viewWillChange = () => {
  ownMove = true;
};
/** Whether the route change now landing was the workspace's own (read once). */
export function takeOwnMove(): boolean {
  const own = ownMove;
  ownMove = false;
  return own;
}

/** Whether focus is on nothing: the page itself. */
const adrift = () => !document.activeElement || document.activeElement === document.body;

/**
 * After a route change, the new view's title (its h1) once it is shown, a view may still be loading;
 * failing that, its first heading. Acts when focus is on the page, or, when `fromWorkspace` (the change
 * was the workspace's own: Run, a run finishing), anywhere inside the workspace.
 */
export function landOnView(fromWorkspace = false, tries = VIEW_RETRIES, asked = inputs): void {
  // the user pressed or clicked something meanwhile: what they did decides where focus is
  if (asked !== inputs) return;
  const main = document.querySelector("main");
  const free = adrift() || (fromWorkspace && !!main?.contains(document.activeElement));
  if (!main || !free || document.querySelector("dialog[open]")) return;
  const title = [...main.querySelectorAll<HTMLElement>("h1")].find((e) => e.getClientRects().length > 0);
  const to = title ?? (tries > 0 ? null : headingIn(main));
  if (to) land(to);
  else if (tries > 0) window.setTimeout(() => landOnView(fromWorkspace, tries - 1, asked), RETRY_MS);
}

/** A control that can no longer hold focus though it is still on the page: disabled, or hidden. */
const lost = (el: Element) => (el as HTMLButtonElement).disabled === true || el.getClientRects().length === 0;

/** Watches for a focused control that disappears and lands focus on the nearest heading; returns the uninstaller.
    Removal is seen by a mutation observer: not every engine fires focusout for a removed element. */
export function installFocusRescue(): () => void {
  let held: { el: Element; ancestors: Element[] } | null = null;
  const onIn = (e: FocusEvent) => {
    const el = e.target;
    held = el instanceof Element && el !== document.body && !el.closest(OWNS_ITS_FOCUS) ? { el, ancestors: ancestorsOf(el) } : null;
  };
  const rescue = (ancestors: Element[], tries: number) => {
    if (!adrift()) return;
    if (document.querySelector("dialog[open]")) return;
    const to = rescueTarget(ancestors);
    if (to) land(to);
    else if (tries > 0) window.setTimeout(() => rescue(ancestors, tries - 1), RETRY_MS);
  };
  // A screen drawn anew under the focus (the settings column while an experiment's analysis settles) takes the focused control
  // with it; the same control drawn again, by its id, within a moment and before the user pressed or clicked anything, has
  // the focus back: from the page, or from the heading the rescue chose meanwhile. A control with another id is left to the rescue.
  let returning: { id: string; asked: number; until: number } | null = null;
  const giveBack = () => {
    if (!returning) return;
    const { id, asked, until } = returning;
    if (asked !== inputs || Date.now() > until) {
      returning = null;
      return;
    }
    const to = document.getElementById(id);
    const now = document.activeElement;
    const rescued = adrift() || (now instanceof HTMLElement && now.tabIndex < 0);
    if (to && rescued && !lost(to)) {
      returning = null;
      to.focus({ preventScroll: true });
    }
  };
  const observer = new MutationObserver(() => {
    if (held && !held.el.isConnected) {
      const { el, ancestors } = held;
      held = null;
      if (el.id) returning = { id: el.id, asked: inputs, until: Date.now() + RETURN_MS };
      window.setTimeout(() => rescue(ancestors, RETRIES));
    }
    giveBack();
  });
  // focus moved away on purpose (a click on the image, another window): nothing to rescue later;
  // but a control disabled or hidden under it (Run, Stop) drops focus to the page: rescue that
  const onOut = (e: FocusEvent) => {
    const el = e.target;
    window.setTimeout(() => {
      if (held?.el !== el || !held.el.isConnected) return;
      const { ancestors } = held;
      held = null;
      if (el instanceof Element && lost(el) && adrift()) rescue(ancestors, RETRIES);
    });
  };
  document.addEventListener("focusin", onIn);
  document.addEventListener("focusout", onOut);
  document.addEventListener("keydown", onInput, true);
  document.addEventListener("pointerdown", onInput, true);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("focusin", onIn);
    document.removeEventListener("focusout", onOut);
    document.removeEventListener("keydown", onInput, true);
    document.removeEventListener("pointerdown", onInput, true);
    observer.disconnect();
  };
}
