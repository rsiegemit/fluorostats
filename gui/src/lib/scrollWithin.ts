// Bring an element into view by scrolling only the box it scrolls in, never the window:
// `scrollIntoView` scrolls every scrollable ancestor, the document too, which moves the
// app's own title bar off the top of the window.

/** The nearest ancestor of `el` whose content scrolls vertically, or null. */
export function scrollBox(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if ((y === "auto" || y === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** Scroll `el`'s scroll box so that `el`'s top sits at the box's top. */
export function scrollToTop(el: HTMLElement, smooth: boolean): void {
  const box = scrollBox(el);
  if (!box) return;
  const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  box.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
}
